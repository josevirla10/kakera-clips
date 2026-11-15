import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useEffect, useRef } from "react";
import { findPreset } from "../core/render/presets";
import { isPreset } from "../core/template/library";
import { useT, useTDynamic } from "../i18n";
import { isFinished, useQueue, type Job } from "../queue";
import { fmtTime } from "../store";

const STATUS_ICON: Record<Job["status"], string> = {
  pending: "⏳",
  preparing: "⚙",
  rendering: "▶",
  done: "✓",
  error: "✕",
  cancelled: "⊘",
};

/** Panel desplegable con los trabajos de exportación. */
export function QueuePanel({ onClose }: { onClose: () => void }) {
  const t = useT();
  const td = useTDynamic();
  const { jobs, cancel, retry, remove, clearFinished } = useQueue();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: PointerEvent) => {
      const el = e.target as HTMLElement;
      if (!ref.current?.contains(el) && !el.closest(".queue-btn")) onClose();
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [onClose]);

  const errorText = (raw?: string) => {
    if (!raw) return "";
    const [code, ...rest] = raw.split(":");
    return td(`errors.${code}`, raw, { detail: rest.join(":") });
  };

  return (
    <div className="popover queue-panel" ref={ref}>
      <div className="queue-head">
        <h4>{t("queue.title")}</h4>
        <button className="small ghost" disabled={!jobs.some(isFinished)} onClick={clearFinished}>{t("queue.clear")}</button>
      </div>
      {jobs.length === 0 && <p className="muted queue-empty">{t("queue.empty")}</p>}
      <ul className="queue-list">
        {jobs.map((j) => {
          const file = j.output.replace(/^.*[\\/]/, "");
          const tplName = isPreset(j.template.id) ? td(`templates.${j.template.id}.name`, j.template.name) : j.template.name;
          return (
            <li key={j.id} className={`job ${j.status}`}>
              <span className="job-icon" title={td(`queue.status.${j.status}`, j.status)}>{STATUS_ICON[j.status]}</span>
              <div className="job-main">
                <div className="job-file" title={j.output}>{file}</div>
                <div className="job-meta">
                  {td(`presets.${findPreset(j.presetId).id}.name`, j.presetId)} · {tplName} · {fmtTime(j.end - j.start)} · {j.fps} fps
                </div>
                {(j.status === "rendering" || j.status === "preparing") && (
                  <div className="job-progress">
                    <div className="bar"><div style={{ width: `${j.progress * 100}%` }} /></div>
                    <span>{Math.round(j.progress * 100)}% {j.speed && `· ${j.speed}`}</span>
                  </div>
                )}
                {j.status === "error" && <div className="job-error" title={errorText(j.error)}>{errorText(j.error) || t("queue.status.error")}</div>}
              </div>
              <div className="job-actions">
                {!isFinished(j) && <button className="small ghost" onClick={() => cancel(j.id)} title={t("queue.cancel")}>✕</button>}
                {(j.status === "error" || j.status === "cancelled") && <button className="small ghost" onClick={() => retry(j.id)} title={t("queue.retry")}>↻</button>}
                {j.status === "done" && <button className="small ghost" onClick={() => revealItemInDir(j.output)} title={t("queue.reveal")}>📂</button>}
                {isFinished(j) && <button className="small ghost" onClick={() => remove(j.id)} title={t("queue.remove")}>🗑</button>}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
