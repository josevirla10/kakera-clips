import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { save } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useEffect, useRef } from "react";
import { renderAssetPng } from "../core/preview/draw";
import { buildRenderArgs, requiredAssets, type Encoder } from "../core/render/ffmpeg";
import { useT, useTDynamic } from "../i18n";
import { buildFileName, getSettings, useSettings } from "../settings";
import { useApp, useTemplate } from "../store";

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

export function ExportPanel() {
  const template = useTemplate();
  const { info, videoPath, encoders, render, set } = useApp();
  const exp = useSettings((s) => s.settings.export);
  const update = useSettings((s) => s.update);
  const t = useT();
  const td = useTDynamic();
  const cancelled = useRef(false);
  const encoder = effectiveEncoder(exp.encoder, encoders);
  const fps = exp.fps === "source" ? (info && info.fps >= 50 ? 60 : 30) : exp.fps;

  useEffect(() => {
    const offs = [
      listen<{ progress: number; speed: string }>("render-progress", (e) => {
        const cur = useApp.getState().render;
        if (cur.state === "rendering") set({ render: { ...cur, ...e.payload } });
      }),
      listen<{ ok: boolean; error?: string }>("render-done", (e) => {
        const cur = useApp.getState().render;
        if (e.payload.ok && cur.state === "rendering") {
          set({ render: { state: "done", output: cur.output } });
          if (getSettings().export.revealAfter) revealItemInDir(cur.output).catch(() => {});
        } else if (!e.payload.ok)
          set({ render: cancelled.current ? { state: "idle" } : { state: "error", message: e.payload.error || "" } });
        cancelled.current = false;
      }),
    ];
    return () => offs.forEach((p) => p.then((off) => off()));
  }, [set]);

  const exportClip = async () => {
    if (!info || !videoPath) return;
    const s = useApp.getState();
    const base = videoPath.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "");
    const fileName = buildFileName(exp.filePattern, { name: base, template: template.id, start: s.inPoint, end: s.outPoint });
    const dir = exp.outputDir ?? videoPath.replace(/[\\/][^\\/]*$/, "");
    const sep = dir.includes("/") && !dir.includes("\\") ? "/" : "\\";
    const suggested = `${dir}${sep}${fileName}`;

    const output =
      !exp.askOutput && exp.outputDir
        ? suggested
        : await save({ defaultPath: suggested, filters: [{ name: t("export.fileType"), extensions: ["mp4"] }] });
    if (!output) return;

    try {
      set({ render: { state: "rendering", progress: 0, speed: "", output } });
      const assets: Record<string, string> = {};
      for (const spec of requiredAssets(template)) {
        const bytes = await renderAssetPng(spec);
        assets[spec.key] = await invoke<string>("write_temp_file", {
          name: `${template.id}-${spec.key}.png`,
          bytes: Array.from(bytes),
        });
      }
      const args = buildRenderArgs({
        template,
        crops: s.crops,
        video: info,
        input: videoPath,
        output,
        start: s.inPoint,
        end: s.outPoint,
        fps,
        encoder,
        quality: exp.quality,
        audioBitrate: exp.audioBitrate,
        assets,
      });
      await invoke("render_clip", { args, duration: s.outPoint - s.inPoint });
    } catch (err) {
      const [code, ...rest] = String(err).split(":");
      set({ render: { state: "error", message: td(`errors.${code}`, String(err), { detail: rest.join(":") }) } });
    }
  };

  const busy = render.state === "rendering";

  return (
    <div className="export">
      <select
        value={encoder}
        onChange={(e) => update("export", { encoder: e.target.value as Encoder })}
        disabled={busy}
        title={t("export.encoder")}
      >
        {encoders.map((e) => (
          <option key={e} value={e}>{e === "libx264" ? t("export.cpu") : ENCODER_LABEL[e]}</option>
        ))}
      </select>
      <select
        value={fps}
        onChange={(e) => update("export", { fps: Number(e.target.value) as 30 | 60 })}
        disabled={busy}
        title="FPS"
      >
        <option value={30}>30 fps</option>
        <option value={60}>60 fps</option>
      </select>
      {busy ? (
        <button
          className="danger"
          onClick={() => {
            cancelled.current = true;
            invoke("cancel_render");
          }}
        >
          {t("export.cancel")}
        </button>
      ) : (
        <button className="primary" disabled={!info} onClick={exportClip}>{t("export.export")}</button>
      )}
      <ExportStatus />
    </div>
  );
}

function ExportStatus() {
  const render = useApp((s) => s.render);
  const t = useT();
  if (render.state === "rendering")
    return (
      <div className="status">
        <div className="bar"><div style={{ width: `${render.progress * 100}%` }} /></div>
        <span>{Math.round(render.progress * 100)}% {render.speed && `· ${render.speed}`}</span>
      </div>
    );
  if (render.state === "done")
    return (
      <button className="status ok link" onClick={() => revealItemInDir(render.output)}>
        {t("export.done")}
      </button>
    );
  if (render.state === "error")
    return <span className="status err" title={render.message}>{t("export.error")}</span>;
  return null;
}
