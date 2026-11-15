import { isPreset } from "../core/template/library";
import { isCustomized } from "../core/template/memory";
import { useState } from "react";
import type { Template } from "../core/template/types";
import { importKclip } from "../kclip-actions";
import { useT, useTDynamic } from "../i18n";
import { useApp } from "../store";

function Thumb({ t }: { t: Template }) {
  const W = 90;
  const H = 160;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="thumb" aria-hidden>
      <rect width={W} height={H} rx={6} fill={t.background.type === "color" ? t.background.color : "url(#blurfill)"} />
      <defs>
        <linearGradient id="blurfill" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1d3b3a" />
          <stop offset="1" stopColor="#2b1d45" />
        </linearGradient>
      </defs>
      {t.slots.map((s) => {
        const w = s.rect.w * W;
        const h = s.rect.h * H;
        const r = Math.min((s.style.radius / t.canvas.w) * W, Math.min(w, h) / 2);
        return (
          <rect
            key={s.id}
            x={s.rect.x * W}
            y={s.rect.y * H}
            width={w}
            height={h}
            rx={r}
            fill={s.role === "camera" ? "var(--cam)" : "var(--game)"}
            fillOpacity={0.85}
            stroke={s.style.border?.color ?? "none"}
            strokeWidth={s.style.border ? 1.5 : 0}
          />
        );
      })}
      {t.images.map((x) => (
        <rect key={x.id} x={x.rect.x * W} y={x.rect.y * H} width={x.rect.w * W} height={x.rect.h * H} rx={2} fill="#ffd60a" fillOpacity={0.35} stroke="#ffd60a" strokeWidth={0.8} strokeDasharray="2 1.5" />
      ))}
      {t.socials.map((x) => (
        <rect key={x.id} x={x.rect.x * W + 3} y={x.rect.y * H} width={Math.max(4, x.rect.w * W - 6)} height={x.rect.h * H} rx={3} fill="#000" fillOpacity={0.55} stroke="#fff" strokeWidth={0.6} />
      ))}
      {t.texts.map((x) => (
        <rect key={x.id} x={x.rect.x * W + 4} y={(x.rect.y + x.rect.h / 2) * H - 3} width={Math.max(4, x.rect.w * W - 8)} height={6} rx={3} fill={x.color} fillOpacity={0.9} />
      ))}
    </svg>
  );
}

export function TemplatePicker() {
  const { templates, templateId, assignTemplate: setTemplate, memory, resetTemplate, library } = useApp();
  const changed = (id: string) => isCustomized(memory, id) || !!library.overrides[id];
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const doImport = async () => {
    const r = await importKclip(t("kclip.fileType")).catch(() => ({ ok: false as const, error: "invalid" as const }));
    if (!r) return;
    setNotice(r.ok ? { ok: true, text: t("kclip.imported", { name: r.name }) } : { ok: false, text: td(`kclip.errors.${r.error}`, r.error) });
    setTimeout(() => setNotice(null), 5000);
  };
  const t = useT();
  const td = useTDynamic();
  return (
    <aside className="templates">
      <div className="templates-head">
        <h3>{t("templates.title")}</h3>
        <button className="small ghost" onClick={doImport} title={t("kclip.importTip")}>⇩ {t("kclip.import")}</button>
      </div>
      {notice && <p className={`tpl-notice ${notice.ok ? "ok" : "err"}`}>{notice.text}</p>}
      <div className="template-list">
        {templates.map((tpl) => (
          <div
            key={tpl.id}
            role="button"
            tabIndex={0}
            className={`template ${tpl.id === templateId ? "active" : ""}`}
            onClick={() => setTemplate(tpl.id)}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setTemplate(tpl.id))}
          >
            <Thumb t={tpl} />
            <div className="template-text">
              <strong>
                {isPreset(tpl.id) ? td(`templates.${tpl.id}.name`, tpl.name) : tpl.name || "—"}
                {changed(tpl.id) && <span className="saved-dot" title={t("templates.customized")} />}
              </strong>
              <small>{isPreset(tpl.id) ? td(`templates.${tpl.id}.description`, tpl.description) : t("templates.mine")}</small>
            </div>
            {isPreset(tpl.id) && changed(tpl.id) && (
              <button
                className="reset-tpl"
                title={t("templates.resetTip")}
                aria-label={t("templates.reset")}
                onClick={(e) => {
                  e.stopPropagation();
                  resetTemplate(tpl.id);
                }}
              >
                ↺
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="legend">
        <span><i style={{ background: "var(--cam)" }} />{t("roles.camera")}</span>
        <span><i style={{ background: "var(--game)" }} />{t("roles.gameplay")}</span>
      </div>
    </aside>
  );
}
