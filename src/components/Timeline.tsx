import { useEffect } from "react";
import { useT } from "../i18n";
import { useSettings } from "../settings";
import { fmtTime, useApp } from "../store";

export function Timeline() {
  const { info, currentTime, inPoint, outPoint, playing, videoEl, setInOut } = useApp();
  const duration = info?.duration ?? 0;
  const t = useT();

  const seek = (t: number) => {
    if (videoEl) videoEl.currentTime = Math.min(Math.max(0, t), duration);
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

  const pct = (t: number) => (duration ? (t / duration) * 100 : 0);

  return (
    <footer className="timeline">
      <button className="play" onClick={toggle} disabled={!info} title={t("timeline.playPause")}>
        {playing ? "❚❚" : "▶"}
      </button>
      <span className="time">{fmtTime(currentTime)}</span>
      <div
        className="track"
        onPointerDown={(e) => {
          if (!duration) return;
          const el = e.currentTarget;
          const go = (x: number) => {
            const r = el.getBoundingClientRect();
            seek(((x - r.left) / r.width) * duration);
          };
          go(e.clientX);
          el.setPointerCapture(e.pointerId);
          el.onpointermove = (ev) => go(ev.clientX);
          el.onpointerup = () => (el.onpointermove = null);
        }}
      >
        <div className="range" style={{ left: `${pct(inPoint)}%`, width: `${pct(outPoint - inPoint)}%` }} />
        <div className="playhead" style={{ left: `${pct(currentTime)}%` }} />
      </div>
      <span className="time muted">{fmtTime(duration)}</span>
      <div className="inout">
        <button onClick={markIn} disabled={!info} title={t("timeline.markInTip")}>[ {t("timeline.markIn")} <b>{fmtTime(inPoint)}</b></button>
        <button onClick={markOut} disabled={!info} title={t("timeline.markOutTip")}>{t("timeline.markOut")} <b>{fmtTime(outPoint)}</b> ]</button>
        <span className="clip-len">{(outPoint - inPoint).toFixed(1)} s</span>
      </div>
    </footer>
  );
}
