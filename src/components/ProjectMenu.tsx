import { useEffect, useRef, useState } from "react";
import { useT, useTDynamic } from "../i18n";
import { discardRestore, applyProject, openProject, saveProject, useProject, type OpenResult } from "../project-actions";
import { useApp } from "../store";

/** Menú "Proyecto": abrir, guardar, guardar como y recientes. También atajos Ctrl+S / Ctrl+Shift+S / Ctrl+O. */
export function ProjectMenu({ onError }: { onError: (msg: string) => void }) {
  const t = useT();
  const td = useTDynamic();
  const { path, dirty, recent } = useProject();
  const videoPath = useApp((s) => s.videoPath);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const filter = t("project.fileType");

  const report = (r: OpenResult) => {
    if (r && !r.ok) onError(td(`project.errors.${r.error}`, r.error));
  };
  const doOpen = async (p?: string) => {
    setOpen(false);
    report(await openProject(filter, p).catch(() => ({ ok: false as const, error: "read_failed" as const })));
  };
  const doSave = async (as: boolean) => {
    setOpen(false);
    await saveProject(as, filter).catch((e) => onError(String(e)));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey) return;
      const k = e.key.toLowerCase();
      if (k === "s") {
        e.preventDefault();
        if (useApp.getState().videoPath) void doSave(e.shiftKey);
      } else if (k === "o") {
        e.preventDefault();
        void doOpen();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);

  const name = path?.replace(/^.*[\\/]/, "");
  return (
    <div className="menu-anchor" ref={ref}>
      <button onClick={() => setOpen(!open)} title={name ? `${name}${dirty ? ` · ${t("project.unsaved")}` : ""}` : t("project.menuTip")}>
        {t("project.menu")}
        {name && <span className="project-name">· {name}</span>}
        {dirty && <b className="dirty-dot" title={t("project.unsaved")}>•</b>} ▾
      </button>
      {open && (
        <div className="popover project-menu" style={{ left: 0, right: "auto" }}>
          <button onClick={() => doOpen()}>📂 {t("project.open")} <kbd>Ctrl+O</kbd></button>
          <button disabled={!videoPath} onClick={() => doSave(false)}>💾 {t("project.save")} <kbd>Ctrl+S</kbd></button>
          <button disabled={!videoPath} onClick={() => doSave(true)}>💾 {t("project.saveAs")} <kbd>Ctrl+Shift+S</kbd></button>
          {recent.length > 0 && (
            <>
              <h4>{t("project.recent")}</h4>
              {recent.map((r) => (
                <button key={r} className="recent" onClick={() => doOpen(r)} title={r}>
                  {r.replace(/^.*[\\/]/, "")}
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Aviso al arrancar: recuperar la sesión anterior (autoguardada). */
export function RestoreBanner({ onError }: { onError: (msg: string) => void }) {
  const t = useT();
  const offer = useProject((s) => s.restoreOffer);
  if (!offer) return null;
  const video = offer.data.videoPath.replace(/^.*[\\/]/, "");
  return (
    <div className="restore-banner">
      <span>
        ⟲ {t("project.restoreQuestion")} <b>{video}</b>
      </span>
      <button
        className="small primary"
        onClick={async () => {
          const r = await applyProject(offer.data, offer.path).catch(() => ({ ok: false as const, error: "video_missing" as const }));
          if (!r.ok) onError(t("project.errors.video_missing"));
        }}
      >
        {t("project.restore")}
      </button>
      <button className="small ghost" onClick={discardRestore}>{t("project.discard")}</button>
    </div>
  );
}
