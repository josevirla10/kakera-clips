import { useEffect, useRef, useState } from "react";
import { downsample, suggestClip, type Highlight, type Sensitivity } from "../core/highlights";
import { useT, useTDynamic } from "../i18n";
import { LOUDNESS_STEP, useHighlights } from "../highlights";
import { fmtTime, useApp } from "../store";

/** Lleva el clip a un momento destacado: entrada/salida alrededor del pico y cabezal al inicio. */
export function goToHighlight(h: Highlight, onView?: (start: number, end: number) => void) {
  const app = useApp.getState();
  if (!app.info) return;
  const { clipLen } = useHighlights.getState();
  const clip = suggestClip(h.time, clipLen, app.info.duration);
  app.setInOut(clip.start, clip.end);
  if (app.videoEl) app.videoEl.currentTime = clip.start;
  onView?.(clip.start, clip.end);
}

/** Botón "✨ Momentos" de la barra de la línea de tiempo con la lista de momentos destacados. */
export function HighlightsMenu({ onView }: { onView: (start: number, end: number) => void }) {
  const t = useT();
  const td = useTDynamic();
  const h = useHighlights();
  const info = useApp((s) => s.info);
  const inPoint = useApp((s) => s.inPoint);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);

  // Momento actual: el más cercano al clip marcado (para ◀ ▶)
  const current = h.items.findIndex((x) => Math.abs(suggestClip(x.time, h.clipLen, info?.duration ?? 0).start - inPoint) < 0.6);
  const go = (i: number) => h.items[i] && goToHighlight(h.items[i], onView);

  return (
    <div className="menu-anchor" ref={ref}>
      <div className="hl-group">
        <button className={`small ${h.items.length ? "has-hl" : ""}`} disabled={!info} onClick={() => setOpen(!open)} title={t("hl.tip")}>
          ✨ {t("hl.button")}
          {h.items.length > 0 && <b className="count">{h.items.length}</b>}
        </button>
        {h.items.length > 0 && (
          <>
            <button className="small" onClick={() => go(current > 0 ? current - 1 : h.items.length - 1)} title={t("hl.prev")}>◀</button>
            <button className="small" onClick={() => go(current >= 0 ? (current + 1) % h.items.length : 0)} title={t("hl.next")}>▶</button>
          </>
        )}
      </div>
      {open && (
        <div className="popover hl-menu" style={{ left: 0, right: "auto", top: "auto", bottom: "calc(100% + 8px)" }}>
          <h4>{t("hl.title")}</h4>
          {!h.levels && !h.analyzing && (
            <>
              <p className="insp-hint">{t("hl.intro")}</p>
              <button className="primary" onClick={() => h.analyze()}>{t("hl.analyze")}</button>
            </>
          )}
          {h.analyzing && (
            <div className="dl-progress">
              <div className="bar"><div style={{ width: `${h.progress * 100}%` }} /></div>
              <span>{Math.round(h.progress * 100)}%</span>
            </div>
          )}
          {h.error && <small className="err">{td(`errors.${h.error.split(":")[0]}`, h.error)}</small>}
          {h.levels && (
            <>
              <div className="insp-field">
                <span>{t("hl.sensitivity")}</span>
                <div className="segmented">
                  {(["low", "medium", "high"] as Sensitivity[]).map((s) => (
                    <button key={s} className={h.sensitivity === s ? "on" : ""} onClick={() => h.setSensitivity(s)}>
                      {t(s === "low" ? "hl.low" : s === "medium" ? "hl.medium" : "hl.high")}
                    </button>
                  ))}
                </div>
              </div>
              <div className="insp-field">
                <span>{t("hl.clipLen")}</span>
                <div className="segmented">
                  {[15, 30, 45, 60].map((n) => (
                    <button key={n} className={h.clipLen === n ? "on" : ""} onClick={() => h.setClipLen(n)}>{n} s</button>
                  ))}
                </div>
              </div>
              {h.items.length === 0 ? (
                <p className="insp-hint">{t("hl.none")}</p>
              ) : (
                <ul className="hl-list">
                  {h.items.map((x, i) => (
                    <li key={x.time}>
                      <button className={i === current ? "on" : ""} onClick={() => go(i)}>
                        <span className="hl-time">{fmtTime(x.time)}</span>
                        <span className="hl-bar"><span style={{ width: `${Math.min(100, (x.excess / 20) * 100)}%` }} /></span>
                        <small>+{x.excess.toFixed(0)} dB</small>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <small className="muted">{t("hl.hint")}</small>
              <button className="small ghost" disabled={h.analyzing} onClick={() => h.analyze()} title={t("hl.reanalyzeTip")}>
                ↻ {t("hl.reanalyze")}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Curva de volumen y marcas ✨ dibujadas en la pista (para la vista visible). */
export function LoudnessTrack({ view }: { view: { start: number; end: number } }) {
  const { levels, items } = useHighlights();
  if (!levels) return null;
  const POINTS = 400;
  const a = Math.max(0, Math.floor(view.start / LOUDNESS_STEP));
  const b = Math.min(levels.length, Math.ceil(view.end / LOUDNESS_STEP));
  const vals = downsample(levels, a, b, POINTS);
  const lo = -60;
  const hi = 0;
  const y = (v: number) => 100 - Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100));
  const pts = vals.map((v, i) => `${(i / (POINTS - 1)) * 100},${y(v)}`).join(" ");
  const span = Math.max(1e-6, view.end - view.start);
  return (
    <>
      <svg className="loudness" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        <polygon points={`0,100 ${pts} 100,100`} />
      </svg>
      {items
        .filter((x) => x.time >= view.start && x.time <= view.end)
        .map((x) => (
          <button
            key={x.time}
            className="hl-mark"
            style={{ left: `${((x.time - view.start) / span) * 100}%` }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => goToHighlight(x)}
            title={`${fmtTime(x.time)} · +${x.excess.toFixed(0)} dB`}
          >
            ✨
          </button>
        ))}
    </>
  );
}
