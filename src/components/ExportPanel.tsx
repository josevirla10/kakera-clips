import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import type { Encoder } from "../core/render/ffmpeg";
import { EXPORT_PRESETS, exceedsDuration, findPreset, presetScale } from "../core/render/presets";
import { scaleTemplate } from "../core/template/presets";
import { wordsInRange } from "../core/captions";
import { isPreset } from "../core/template/library";
import { useT, useTDynamic } from "../i18n";
import { isFinished, reservedOutputs, useQueue, type JobDraft } from "../queue";
import { buildFileName, getSettings, useSettings } from "../settings";
import { fmtTime, segmentsOf, useApp, useTemplate } from "../store";
import { keptDuration, keptSegments } from "../core/segments";
import { seedCrops } from "../core/template/memory";
import { QueuePanel } from "./QueuePanel";

export const ENCODER_LABEL: Record<Exclude<Encoder, "libx264">, string> = {
  h264_nvenc: "NVIDIA (NVENC)",
  h264_amf: "AMD (AMF)",
  h264_qsv: "Intel (QuickSync)",
};

/** Encoder realmente usado: el elegido si funciona en este equipo; si no, el primero detectado. */
export function effectiveEncoder(choice: Encoder | "auto", detected: Encoder[]): Encoder {
  if (choice !== "auto" && detected.includes(choice)) return choice;
  return detected[0] ?? "libx264";
}

/** Vuelve a detectar encoders (al arrancar y al cambiar la carpeta de FFmpeg). */
export async function refreshEncoders() {
  const list = await invoke<Encoder[]>("detect_encoders").catch(() => [] as Encoder[]);
  useApp.getState().set({ encoders: list.length ? list : ["libx264"] });
}

const fmtMax = (secs: number) => (secs >= 60 ? `${Math.round(secs / 60)} min` : `${secs} s`);

export function ExportPanel() {
  const t = useT();
  const td = useTDynamic();
  const template = useTemplate();
  const { info, videoPath } = useApp();
  const exp = useSettings((s) => s.settings.export);
  const update = useSettings((s) => s.update);
  const { jobs, currentId, open, setOpen, add } = useQueue();
  const [menu, setMenu] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const menuRef = useRef<HTMLDivElement>(null);
  const preset = findPreset(exp.preset);
  const allSegs = segmentsOf(useApp.getState());
  const duration = keptDuration(allSegs);
  const nothingLeft = allSegs.every((x) => x.removed);
  const tooLong = exceedsDuration(preset, duration);
  const pending = jobs.filter((j) => !isFinished(j)).length;
  const current = jobs.find((j) => j.id === currentId);
  const presetName = (id: string) => td(`presets.${id}.name`, id);

  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [menu]);

  /** Copia del estado actual como trabajo de la cola. */
  const draft = (presetId: string, output: string): JobDraft => {
    const s = useApp.getState();
    const settings = getSettings().export;
    const p = findPreset(presetId);
    const base = settings.fps === "source" ? (s.info!.fps >= 50 ? 60 : 30) : settings.fps;
    // Presets de más resolución que la plantilla (Shorts 1440p): se escala la plantilla entera
    const k = presetScale(p, template.canvas);
    const segments = jobSegments()?.map((seg) => ({ ...seg, template: scaleTemplate(seg.template, k) }));
    return {
      input: s.videoPath!,
      output,
      video: s.info!,
      template: scaleTemplate(structuredClone(template), k),
      crops: structuredClone(s.crops),
      start: s.inPoint,
      end: s.outPoint,
      presetId,
      fps: Math.min(base, p.maxFps),
      encoder: effectiveEncoder(settings.encoder, s.encoders),
      quality: settings.quality,
      audioBitrate: settings.audioBitrate,
      vars: { title: s.clipTitle, handle: getSettings().brand.handle, socials: getSettings().brand.socials },
      captionWords: s.showCaptions && s.transcript ? wordsInRange(s.transcript.words, s.inPoint, s.outPoint) : undefined,
      segments,
    };
  };

  /** Tramos con su plantilla, recortes y zoom (solo si hay cortes o zoom). */
  const jobSegments = () => {
    const s = useApp.getState();
    const all = segmentsOf(s);
    const segs = keptSegments(all);
    if (all.length === 1 && !all[0].zoom && !all[0].removed) return undefined;
    return segs.map((seg) => {
      const tpl = s.templates.find((x) => x.id === seg.templateId) ?? template;
      const crops =
        seg.templateId === s.templateId ? s.crops : s.memory.templates[seg.templateId]?.crops ?? seedCrops(s.crops, tpl, getSettings().editor.aspectLock, s.info ?? undefined);
      return { start: seg.start, end: seg.end, template: structuredClone(tpl), crops: structuredClone(crops), zoom: seg.zoom };
    });
  };

  const suggestedPath = (presetId: string, withSuffix: boolean) => {
    const s = useApp.getState();
    const name = s.videoPath!.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "");
    const tplName = isPreset(template.id) ? template.id : template.name || template.id;
    let file = buildFileName(exp.filePattern, { name, template: tplName, start: s.inPoint, end: s.outPoint });
    if (withSuffix) file = file.replace(/\.mp4$/, `-${findPreset(presetId).suffix}.mp4`);
    const dir = exp.outputDir ?? s.videoPath!.replace(/[\\/][^\\/]*$/, "");
    const sep = dir.includes("/") && !dir.includes("\\") ? "/" : "\\";
    return `${dir}${sep}${file}`;
  };

  const unique = (path: string, extra: string[] = []) =>
    invoke<string>("unique_path", { path, reserved: [...reservedOutputs(), ...extra] }).catch(() => path);

  /** Exportar ahora con el preset elegido (pregunta dónde guardar si así está configurado). */
  const exportNow = async () => {
    if (!info || !videoPath) return;
    const suggested = await unique(suggestedPath(preset.id, false));
    const output =
      !exp.askOutput && exp.outputDir
        ? suggested
        : await save({ defaultPath: suggested, filters: [{ name: t("export.fileType"), extensions: ["mp4"] }] });
    if (!output) return;
    add([draft(preset.id, output)]);
  };

  /** Añadir a la cola uno o varios presets (sin diálogos: usa la carpeta configurada o la del video). */
  const addToQueue = async (ids: string[]) => {
    if (!info || !videoPath || !ids.length) return;
    const planned: string[] = [];
    const drafts: JobDraft[] = [];
    for (const id of ids) {
      const out = await unique(suggestedPath(id, ids.length > 1), planned);
      planned.push(out);
      drafts.push(draft(id, out));
    }
    add(drafts);
    setMenu(false);
    setOpen(true);
  };

  return (
    <div className="export">
      <select value={preset.id} onChange={(e) => update("export", { preset: e.target.value })} title={t("export.preset")}>
        {EXPORT_PRESETS.map((p) => (
          <option key={p.id} value={p.id}>{presetName(p.id)}</option>
        ))}
      </select>
      {tooLong && info && (
        <span className="badge warn" title={t("export.tooLongTip", { preset: presetName(preset.id), max: fmtMax(preset.maxDuration!), len: fmtTime(duration) })}>
          ⚠ {t("export.tooLong", { max: fmtMax(preset.maxDuration!) })}
        </span>
      )}
      <button className="primary" disabled={!info || nothingLeft} onClick={exportNow} title={nothingLeft ? t("cuts.nothingLeft") : undefined}>{t("export.export")}</button>

      <div className="menu-anchor" ref={menuRef}>
        <button
          disabled={!info}
          onClick={() => {
            setPicked([preset.id]);
            setMenu(!menu);
          }}
          title={t("export.addQueueTip")}
        >
          ＋ {t("export.addQueue")}
        </button>
        {menu && (
          <div className="popover preset-menu">
            <h4>{t("export.choosePresets")}</h4>
            {EXPORT_PRESETS.map((p) => (
              <label key={p.id} className="check-row">
                <input
                  type="checkbox"
                  checked={picked.includes(p.id)}
                  onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((x) => x !== p.id))}
                />
                <span>
                  {presetName(p.id)}
                  <small>{td(`presets.${p.id}.desc`, "")}</small>
                </span>
                {exceedsDuration(p, duration) && <i className="warn-dot" title={t("export.tooLong", { max: fmtMax(p.maxDuration!) })}>⚠</i>}
              </label>
            ))}
            <button className="primary" disabled={!picked.length} onClick={() => addToQueue(EXPORT_PRESETS.filter((p) => picked.includes(p.id)).map((p) => p.id))}>
              {t("export.addN", { count: picked.length })}
            </button>
          </div>
        )}
      </div>

      <div className="menu-anchor">
        <button className={`queue-btn ${current ? "busy" : ""}`} onClick={() => setOpen(!open)} title={t("queue.title")}>
          {current ? (
            <>
              <span className="mini-bar"><span style={{ width: `${current.progress * 100}%` }} /></span>
              {Math.round(current.progress * 100)}%
            </>
          ) : (
            t("queue.short")
          )}
          {pending > 0 && <b className="count">{pending}</b>}
        </button>
        {open && <QueuePanel onClose={() => setOpen(false)} />}
      </div>
    </div>
  );
}
