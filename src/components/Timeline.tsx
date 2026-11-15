import { useEffect, useRef, useState } from "react";
import {
  fitView,
  fmtRuler,
  followView,
  moveRange,
  panView,
  resizeEdge,
  scaleRange,
  ticks,
  zoomView,
  type Span,
} from "../core/timeline";
import { useT } from "../i18n";
import { useSettings } from "../settings";
import { fmtTime, segmentsOf, useApp } from "../store";
import { keptDuration } from "../core/segments";
import { SegmentStrip } from "./SegmentStrip";
import { HighlightsMenu, LoudnessTrack } from "./HighlightsMenu";

type DragKind = "move" | "start" | "end" | "scrub" | "pan";
/** Distancia en píxeles para el imán de los bordes al cabezal / inicio / fin. */
const SNAP_PX = 8;

export function Timeline() {
  const { info, currentTime, inPoint, outPoint, playing, videoEl, setInOut } = useApp();
  const wheelSensitivity = useSettings((s) => s.settings.editor.wheelSensitivity);
  const duration = info?.duration ?? 0;
  const t = useT();
  const trackRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<Span>({ start: 0, end: 1 });
  const [drag, setDrag] = useState<DragKind | null>(null);

  // Al abrir un video: en VODs largos, encuadrar el clip; si no, mostrar todo.
  useEffect(() => {
    if (!info) return;
    const { inPoint, outPoint } = useApp.getState();
    setView(info.duration > 300 ? fitView({ start: inPoint, end: outPoint }, info.duration) : { start: 0, end: info.duration });
  }, [info]);

  // Al reproducir, la vista sigue al cabezal.
  useEffect(() => {
    if (playing && duration) setView((v) => followView(v, currentTime, duration));
  }, [playing, currentTime, duration]);

  const span = Math.max(view.end - view.start, 1e-6);
  const pct = (time: number) => ((time - view.start) / span) * 100;
  const timeAt = (clientX: number) => {
    const r = trackRef.current!.getBoundingClientRect();
    return view.start + ((clientX - r.left) / r.width) * span;
  };
  const secsPerPx = () => span / (trackRef.current?.clientWidth || 1);

  const seek = (time: number) => {
    if (videoEl) videoEl.currentTime = Math.min(Math.max(0, time), duration);
  };
  const toggle = () => {
    if (!videoEl) return;
    if (videoEl.paused) {
      if (videoEl.currentTime < inPoint || videoEl.currentTime >= outPoint) videoEl.currentTime = inPoint;
      videoEl.play();
    } else videoEl.pause();
  };
  const markIn = () => setInOut(currentTime, Math.max(outPoint, currentTime + 0.5));
  const markOut = () => setInOut(Math.max(0, Math.min(inPoint, currentTime - 0.5)), Math.max(currentTime, 0.5));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT" || (e.target as HTMLElement).tagName === "SELECT") return;
      if (useSettings.getState().open) return;
      const step = e.shiftKey ? 5 : 1;
      if (e.code === "Space") { e.preventDefault(); toggle(); }
      else if (e.key === "i" || e.key === "I") markIn();
      else if (e.key === "o" || e.key === "O") markOut();
      else if (e.key === "ArrowLeft") seek(currentTime - step);
      else if (e.key === "ArrowRight") seek(currentTime + step);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Rueda: sobre el clip lo alarga/acorta; en el resto hace zoom; Shift+rueda desplaza.
  useEffect(() => {
    const el = trackRef.current;
    if (!el || !duration) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = (Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * wheelSensitivity;
      const at = timeAt(e.clientX);
      if (e.shiftKey) {
        setView((v) => panView(v, delta * secsPerPx(), duration));
        return;
      }
      const { inPoint, outPoint } = useApp.getState();
      const overRange = (e.target as HTMLElement).closest(".range");
      if (overRange && !e.ctrlKey) {
        const r = scaleRange({ start: inPoint, end: outPoint }, Math.exp(-delta * 0.0015), at, duration);
        setInOut(r.start, r.end);
      } else {
        setView((v) => zoomView(v, Math.exp(delta * 0.0015), at, duration));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  const startDrag = (kind: DragKind) => (e: React.PointerEvent) => {
    if (e.button !== 0 || !duration) return;
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    const startRange = { start: inPoint, end: outPoint };
    const startView = view;
    const spp = secsPerPx();
    setDrag(kind);
    if (kind === "scrub") seek(timeAt(e.clientX));

    const move = (ev: PointerEvent) => {
      const dt = (ev.clientX - x0) * spp;
      const tol = SNAP_PX * spp;
      const snaps = [useApp.getState().currentTime, 0, duration];
      if (kind === "scrub") seek(timeAt(ev.clientX));
      else if (kind === "pan") setView(panView(startView, -dt, duration));
      else if (kind === "move") {
        const r = moveRange(startRange, dt, duration);
        setInOut(r.start, r.end);
      } else {
        const edgeTime = (kind === "start" ? startRange.start : startRange.end) + dt;
        const r = resizeEdge(startRange, kind, edgeTime, duration, ev.altKey ? [] : snaps, tol);
        setInOut(r.start, r.end);
        // Mostrar el fotograma del borde mientras se ajusta
        if (videoEl?.paused) seek(kind === "start" ? r.start : r.end);
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDrag(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const { marks } = ticks(view, 10);
  const zoomed = duration > 0 && span < duration - 0.01;
  const clipLen = outPoint - inPoint;
  const segs = segmentsOf(useApp.getState());
  const removedSegs = segs.filter((x) => x.removed);
  const finalLen = removedSegs.length ? keptDuration(segs) : clipLen;

  return (
    <footer className="timeline">
      {/* Barra de herramientas: reproducción · herramientas · entrada/salida */}
      <div className="tl-toolbar">
        <button className="play" onClick={toggle} disabled={!info} title={t("timeline.playPause")}>
          {playing ? "❚❚" : "▶"}
        </button>
        <span className="time">
          {fmtTime(currentTime)} <span className="muted">/ {fmtTime(duration)}</span>
        </span>
        <div className="tl-sep" />
        <div className="tl-tools">
          <button
            className="small"
            disabled={!info || currentTime <= inPoint + 0.25 || currentTime >= outPoint - 0.25}
            onClick={() => useApp.getState().addCut()}
            title={t("cuts.addTip")}
          >
            ✂ {t("timeline.cut")}
          </button>
          <button className="small" disabled={!info} onClick={() => setView(fitView({ start: inPoint, end: outPoint }, duration))} title={t("timeline.fitClip")}>
            ◎ {t("timeline.fit")}
          </button>
          <button className="small" disabled={!info || !zoomed} onClick={() => setView({ start: 0, end: duration })} title={t("timeline.showAll")}>
            ⤢ {t("timeline.all")}
          </button>
          <div className="tl-sep" />
          <HighlightsMenu onView={(start, end) => setView(fitView({ start, end }, duration))} />
        </div>
        <div className="spacer" />
        <div className="inout">
          <button onClick={markIn} disabled={!info} title={t("timeline.markInTip")}>[ {t("timeline.markIn")} <b>{fmtTime(inPoint)}</b></button>
          <button onClick={markOut} disabled={!info} title={t("timeline.markOutTip")}>{t("timeline.markOut")} <b>{fmtTime(outPoint)}</b> ]</button>
          {info && <span className="clip-total" title={removedSegs.length ? t("cuts.finalTip", { total: clipLen.toFixed(1) }) : undefined}>{finalLen.toFixed(1)} s</span>}
        </div>
      </div>

      <div className="track-wrap">
        <div ref={trackRef} className={`track ${drag ? `dragging-${drag}` : ""}`} onPointerDown={startDrag("scrub")} title={info ? t("timeline.trackTip") : undefined}>
          <LoudnessTrack view={view} />
          <div className="ruler">
            {marks.map((m) => (
              <span key={m} style={{ left: `${pct(m)}%` }}>{fmtRuler(m)}</span>
            ))}
          </div>
          {info && (
            <div
              className={`range ${drag === "move" || drag === "start" || drag === "end" ? "active" : ""}`}
              style={{ left: `${pct(inPoint)}%`, width: `${(clipLen / span) * 100}%` }}
              onPointerDown={startDrag("move")}
              onDoubleClick={() => {
                seek(inPoint);
                videoEl?.play();
              }}
              title={t("timeline.rangeTip")}
            >
              <i className="edge start" onPointerDown={startDrag("start")}>
                {(drag === "start" || drag === "move") && <em>{fmtTime(inPoint)}</em>}
              </i>
              <span className="range-len" title={removedSegs.length ? t("cuts.finalTip", { total: clipLen.toFixed(1) }) : undefined}>
                {finalLen.toFixed(1)} s{removedSegs.length ? " ✂" : ""}
              </span>
              <i className="edge end" onPointerDown={startDrag("end")}>
                {(drag === "end" || drag === "move") && <em>{fmtTime(outPoint)}</em>}
              </i>
            </div>
          )}
          {removedSegs.map((x) => (
            <div key={`rm-${x.start}`} className="removed-zone" style={{ left: `${pct(x.start)}%`, width: `${((x.end - x.start) / span) * 100}%` }} />
          ))}
          <div className="playhead" style={{ left: `${pct(currentTime)}%` }} />
        </div>

        {info && <SegmentStrip view={view} />}

        {/* Mini-mapa: solo con zoom. Arrastra la ventana para desplazarte. */}
        <div className={`overview ${zoomed ? "" : "hidden"}`}>
          {duration > 0 && (
            <>
              <div className="ov-range" style={{ left: `${(inPoint / duration) * 100}%`, width: `${(clipLen / duration) * 100}%` }} />
              <div
                className="ov-window"
                style={{ left: `${(view.start / duration) * 100}%`, width: `${(span / duration) * 100}%` }}
                onPointerDown={(e) => {
                  // En el mini-mapa, 1 px = duración / ancho del mini-mapa
                  const w = (e.currentTarget.parentElement as HTMLElement).clientWidth;
                  const x0 = e.clientX;
                  const v0 = view;
                  e.preventDefault();
                  const move = (ev: PointerEvent) => setView(panView(v0, ((ev.clientX - x0) / w) * duration, duration));
                  const up = () => {
                    window.removeEventListener("pointermove", move);
                    window.removeEventListener("pointerup", up);
                  };
                  window.addEventListener("pointermove", move);
                  window.addEventListener("pointerup", up);
                }}
              />
            </>
          )}
        </div>
      </div>

    </footer>
  );
}
