import { useEffect, useState } from "react";
import { DEFAULT_CAPTIONS, cueText, groupCues, replaceCueText, type CaptionMode } from "../core/captions";
import type { Captions, TextLayer } from "../core/template/types";
import { useT, useTDynamic } from "../i18n";
import { useSettings } from "../settings";
import { fmtTime, segmentsOf, useApp, useTemplate } from "../store";
import { keptDuration, silenceRanges } from "../core/segments";
import { ENGINE_SIZE, MODEL_SIZE, useWhisper, type EngineId, type ModelId } from "../whisper";
import { ColorInput, Field, Section, Segmented, TextFields } from "./Inspector";

export const LANGUAGES = ["auto", "es", "en", "pt", "fr", "it", "de"] as const;

/** Barra de progreso de una descarga de whisper (motor o modelo). */
export function DownloadRow({ id, label, size }: { id: string; label: string; size: number }) {
  const t = useT();
  const td = useTDynamic();
  const { downloads, errors, engines, models, download, cancel, remove } = useWhisper();
  const [kind, which] = id.split(":");
  const installed = kind === "engine" ? engines.includes(which as EngineId) : models.includes(which as ModelId);
  const d = downloads[id];
  const err = errors[id];
  const pct = d && d.total ? d.received / d.total : 0;
  return (
    <div className="dl-row">
      <div className="dl-info">
        <b>{label}</b>
        <small className="muted">{installed ? t("subs.installed") : `${size} MB`}</small>
        {err && <small className="err">{td(`errors.${err.split(":")[0]}`, err)}</small>}
      </div>
      {d ? (
        <div className="dl-progress">
          <div className="bar"><div style={{ width: `${pct * 100}%` }} /></div>
          <span>{d.total ? `${Math.round(pct * 100)}%` : "…"}</span>
          <button className="small ghost" onClick={() => cancel(id)} title={t("queue.cancel")}>✕</button>
        </div>
      ) : installed ? (
        <button className="small ghost" onClick={() => remove(id)} title={t("subs.deleteTip")}>🗑</button>
      ) : (
        <button className="small" onClick={() => download(id)}>{t("subs.download")}</button>
      )}
    </div>
  );
}

/** Panel lateral: preparar whisper, generar, estilo y corrección de la transcripción. */
export function SubtitlesPanel() {
  const t = useT();
  const td = useTDynamic();
  const tpl = useTemplate();
  const { set, transcript, showCaptions, inPoint, outPoint, videoEl, info, updateTemplate } = useApp();
  const sub = useSettings((s) => s.settings.subtitles);
  const update = useSettings((s) => s.update);
  const w = useWhisper();
  const cfg = tpl.captions ?? DEFAULT_CAPTIONS;
  const engine: EngineId = sub.engine === "cuda" && w.engines.includes("cuda") ? "cuda" : "cpu";
  const ready = w.engines.length > 0 && w.models.includes(sub.model);

  useEffect(() => {
    w.refresh();
  }, []);

  const patchCaptions = (patch: Partial<Captions>, key: string) =>
    updateTemplate({ ...tpl, captions: { ...cfg, ...patch } }, `cap-${key}`);
  const patchLayer = (patch: Partial<TextLayer>, key: string) => patchCaptions({ layer: { ...cfg.layer, ...patch } }, key);

  const words = transcript?.words ?? [];
  const cues = groupCues(words, cfg);
  const visible = cues.filter((c) => c.end > inPoint && c.start < outPoint);

  return (
    <aside className="inspector subs-panel">
      <div className="insp-head">
        <b>{t("subs.title")}</b>
        <div className="spacer" />
        <button className="small primary" onClick={() => set({ subsPanel: false, selectedLayer: null })}>{t("layout.done")}</button>
      </div>

      {!ready && (
        <Section title={t("subs.setup")}>
          <p className="insp-hint">{t("subs.setupHint")}</p>
          <div className="setup-step">
            <b>1 · {t("subs.stepEngine")}</b>
            <small className="muted">{t("subs.stepEngineHint")}</small>
          </div>
          <DownloadRow id={`engine:${sub.engine}`} label={t(sub.engine === "cuda" ? "subs.engineCuda" : "subs.engineCpu")} size={ENGINE_SIZE[sub.engine]} />
          <div className="setup-step">
            <b>2 · {t("subs.stepModel")}</b>
            <small className="muted">{t("subs.stepModelHint")}</small>
          </div>
          <DownloadRow id={`model:${sub.model}`} label={td(`subs.model_${sub.model}`, sub.model)} size={MODEL_SIZE[sub.model]} />
          <small className="muted">{t("subs.moreInSettings")}</small>
        </Section>
      )}

      <Section title={t("subs.generate")}>
        <Field label={t("subs.language")}>
          <select value={sub.language} onChange={(e) => update("subtitles", { language: e.target.value })}>
            {LANGUAGES.map((l) => (
              <option key={l} value={l}>{td(`subs.lang_${l}`, l)}</option>
            ))}
          </select>
        </Field>
        {w.transcribing ? (
          <div className="dl-progress">
            <div className="bar"><div style={{ width: `${w.progress * 100}%` }} /></div>
            <span>{Math.round(w.progress * 100)}%</span>
          </div>
        ) : (
          <button className="primary" disabled={!ready || !info} onClick={() => w.transcribe()}>
            {transcript ? t("subs.regenerate") : t("subs.generateBtn", { range: fmtTime(outPoint - inPoint) })}
          </button>
        )}
        {!ready && (
          <small className="warn-text">
            {t(!w.engines.length && !w.models.includes(sub.model) ? "subs.missingBoth" : !w.engines.length ? "subs.missingEngine" : "subs.missingModel")}
          </small>
        )}
        {ready && <small className="muted">{t("subs.usingEngine", { engine: t(engine === "cuda" ? "subs.engineCuda" : "subs.engineCpu") })}</small>}
        {w.error && <small className="err">{td(`errors.${w.error.split(":")[0]}`, w.error)}</small>}
      </Section>

      {transcript && (
        <>
          <Section title={t("subs.style")}>
            <label className="inline">
              <input type="checkbox" checked={showCaptions} onChange={(e) => set({ showCaptions: e.target.checked })} />
              {t("subs.show")}
            </label>
            <Field label={t("subs.mode")}>
              <Segmented
                value={cfg.mode}
                options={[["karaoke", t("subs.karaoke")], ["word", t("subs.word")], ["phrase", t("subs.phrase")]]}
                onChange={(v) => patchCaptions({ mode: v as CaptionMode }, "mode")}
              />
            </Field>
            {cfg.mode !== "word" && (
              <Field label={t("subs.maxWords")}>
                <div className="inline">
                  <input type="range" min={1} max={8} value={cfg.maxWords} onChange={(e) => patchCaptions({ maxWords: Number(e.target.value) }, "words")} />
                  <b className="num">{cfg.maxWords}</b>
                </div>
              </Field>
            )}
            {cfg.mode !== "phrase" && (
              <Field label={t("subs.highlight")}>
                <ColorInput value={cfg.highlight} onChange={(c) => patchCaptions({ highlight: c }, "hl")} />
              </Field>
            )}
            <small className="muted">{t("subs.moveHint")}</small>
          </Section>
          <SilenceSection />
          <TextFields tpl={tpl} layer={cfg.layer} patchText={patchLayer} save={updateTemplate} styleOnly title={t("subs.textStyle")} />
          <Section title={t("subs.transcript", { count: visible.length })}>
            <div className="cue-list">
              {visible.map((cue) => (
                <CueRow
                  key={`${cue.from}-${cue.start}`}
                  time={fmtTime(Math.max(0, cue.start - inPoint))}
                  text={cueText(words, cue)}
                  onSeek={() => videoEl && (videoEl.currentTime = cue.start)}
                  onChange={(text) => set({ transcript: { ...transcript, words: replaceCueText(words, cue, text) } })}
                />
              ))}
              {visible.length === 0 && <p className="insp-hint">{t("subs.noneInRange")}</p>}
            </div>
          </Section>
        </>
      )}
    </aside>
  );
}

/** Quitar silencios: propone cortar donde nadie habla, usando los tiempos de la transcripción. */
function SilenceSection() {
  const t = useT();
  const s = useApp();
  const [minGap, setMinGap] = useState(0.8);
  const [pad, setPad] = useState(0.15);
  const words = s.transcript?.words ?? [];
  const ranges = silenceRanges(words, s.inPoint, s.outPoint, minGap, pad);
  const removeSecs = ranges.reduce((n, r) => n + (r.end - r.start), 0);
  const hasAuto = s.cuts.some((c) => c.auto) || s.baseRemovedAuto;
  const finalLen = keptDuration(segmentsOf(s));
  return (
    <Section title={t("silence.title")}>
      <p className="insp-hint">{t("silence.hint")}</p>
      <Field label={t("silence.minGap")}>
        <div className="inline">
          <input type="range" min={0.3} max={2} step={0.1} value={minGap} onChange={(e) => setMinGap(Number(e.target.value))} />
          <b className="num">{minGap.toFixed(1)} s</b>
        </div>
      </Field>
      <Field label={t("silence.pad")} hint={t("silence.padHint")}>
        <div className="inline">
          <input type="range" min={0} max={0.4} step={0.05} value={pad} onChange={(e) => setPad(Number(e.target.value))} />
          <b className="num">{pad.toFixed(2)} s</b>
        </div>
      </Field>
      <small className="muted">
        {ranges.length ? t("silence.preview", { count: ranges.length, secs: removeSecs.toFixed(1) }) : t("silence.none")}
      </small>
      <div className="btn-row">
        <button className="small primary" disabled={!ranges.length} onClick={() => s.applySilences(ranges)}>
          ✂ {t("silence.apply", { count: ranges.length })}
        </button>
        {hasAuto && <button className="small" onClick={() => s.restoreSilences()}>↺ {t("silence.restore")}</button>}
      </div>
      {hasAuto && <small className="ok">{t("silence.applied", { len: finalLen.toFixed(1) })}</small>}
    </Section>
  );
}

/** Una frase editable: se guarda al salir del campo o con Enter. */
function CueRow({ time, text, onSeek, onChange }: { time: string; text: string; onSeek: () => void; onChange: (t: string) => void }) {
  const t = useT();
  const [value, setValue] = useState(text);
  useEffect(() => setValue(text), [text]);
  const commit = () => value !== text && onChange(value);
  return (
    <div className="cue">
      <button className="cue-time" onClick={onSeek} title={t("subs.seek")}>{time}</button>
      <input
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
      />
      <button className="small ghost" onClick={() => onChange("")} title={t("subs.deleteCue")}>✕</button>
    </div>
  );
}
