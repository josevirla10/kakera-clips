import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import "./App.css";
import logo from "./assets/logo.png";
import { ExportPanel, refreshEncoders } from "./components/ExportPanel";
import { Inspector } from "./components/Inspector";
import { SubtitlesPanel } from "./components/SubtitlesPanel";
import { Splitter } from "./components/Splitter";
import { ProjectMenu, RestoreBanner } from "./components/ProjectMenu";
import { initProjects, openProject, PROJECT_EXT } from "./project-actions";
import { ShortcutsModal, useShortcuts } from "./components/ShortcutsModal";
import { initWhisper } from "./whisper";
import { initProxy, setLightPreview, useProxy } from "./proxy";
import { initHighlights } from "./highlights";
import { SettingsModal } from "./components/SettingsModal";
import { PreviewCanvas } from "./components/PreviewCanvas";
import { SourceView } from "./components/SourceView";
import { TemplatePicker } from "./components/TemplatePicker";
import { Timeline } from "./components/Timeline";
import type { VideoInfo } from "./core/template/types";
import { useT, useTDynamic } from "./i18n";
import { initQueue } from "./queue";
import { useSettings } from "./settings";
import { useApp } from "./store";

const VIDEO_EXT = ["mp4", "mov", "mkv", "webm", "m4v"];

export default function App() {
  const { loadVideo, info, videoPath, editMode, subsPanel, transcript, set } = useApp();
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const t = useT();
  const td = useTDynamic();
  const openSettings = useSettings((s) => s.setOpen);
  const layout = useSettings((s) => s.settings.layout);
  const updateSettings = useSettings((s) => s.update);
  const sidePanel = editMode || subsPanel;
  const setLayout = (patch: Partial<typeof layout>) => updateSettings("layout", patch);
  const width = (sel: string) => document.querySelector(sel)?.getBoundingClientRect().width ?? 0;
  /** Errores del backend llegan como "codigo" o "codigo:detalle". */
  const errorText = (raw: string) => {
    if (raw.startsWith("project_")) return td(`project.errors.${raw.slice(8)}`, raw);
    const [code, ...rest] = raw.split(":");
    return td(`errors.${code}`, raw, { detail: rest.join(":").trim() });
  };

  const load = async (path: string) => {
    try {
      setError(null);
      const meta = await invoke<VideoInfo>("probe_video", { path });
      loadVideo(path, convertFileSrc(path), meta);
    } catch (e) {
      setError(String(e));
    }
  };

  const pick = async () => {
    const path = await open({ multiple: false, filters: [{ name: "Video", extensions: VIDEO_EXT }] });
    if (typeof path === "string") load(path);
  };

  // Primero la configuración (incluye la carpeta de FFmpeg), luego detectar encoders.
  useEffect(() => {
    initQueue();
    initWhisper();
    initProxy();
    initHighlights();
    useSettings.getState().load().then(() => {
      useApp.getState().loadPersisted().then(() => initProjects());
      refreshEncoders();
    });
  }, []);

  useEffect(() => {
    const un = getCurrentWebview().onDragDropEvent((e) => {
      if (e.payload.type === "over" || e.payload.type === "enter") setDragging(true);
      else if (e.payload.type === "leave") setDragging(false);
      else if (e.payload.type === "drop") {
        setDragging(false);
        const ext = (p: string) => p.split(".").pop()!.toLowerCase();
        const project = e.payload.paths.find((p) => ext(p) === PROJECT_EXT);
        if (project) {
          openProject(t("project.fileType"), project).then((r) => r && !r.ok && setError(`project_${r.error}`));
          return;
        }
        const file = e.payload.paths.find((p) => VIDEO_EXT.includes(ext(p)));
        if (file) load(file);
      }
    });
    return () => void un.then((f) => f());
  }, []);

  return (
    <div
      className={`app ${dragging ? "dragging" : ""}`}
      style={{
        ["--side-w" as string]: layout.sideW ? `${layout.sideW}px` : undefined,
        ["--timeline-h" as string]: layout.timelineH ? `${layout.timelineH}px` : undefined,
      }}
    >
      <header className="topbar">
        <div className="brand">
          <img className="logo" src={logo} alt="" /> Kakera <b>Clips</b>
        </div>
        <button onClick={pick}>{t("app.openVideo")}</button>
        <ProjectMenu onError={setError} />
        {info && videoPath && (
          <span className="file-meta" title={videoPath}>
            {videoPath.replace(/^.*[\\/]/, "")} · {info.width}×{info.height} · {Math.round(info.fps)} fps · {info.codec}
          </span>
        )}
        {error && <span className="status err" title={errorText(error)}>{errorText(error)}</span>}
        <div className="spacer" />
        <ExportPanel />
        <button className="icon-btn" onClick={() => useShortcuts.getState().set(true)} title={t("keys.button")} aria-label={t("keys.title")}>
          ⌨
        </button>
        <button className="icon-btn" onClick={() => openSettings(true)} title={t("settings.open")} aria-label={t("settings.title")}>
          ⚙
        </button>
      </header>

      <div className="side-wrap">
        <RestoreBanner onError={setError} />
      <TemplatePicker />
        <Splitter
          axis="x"
          current={() => width(".templates")}
          min={180}
          max={() => 480}
          onChange={(px) => setLayout({ sideW: px })}
          onReset={() => setLayout({ sideW: null })}
          title={t("layout2.resizeTip")}
        />
      </div>

      <main
        className={`workspace ${sidePanel ? "editing" : ""}`}
        style={layout.resultW ? { gridTemplateColumns: `minmax(0, 1fr) ${layout.resultW + (sidePanel ? 284 : 0)}px` } : undefined}
      >
        <section className="pane">
          <div className="pane-title with-action">
            <span>{t("panes.original")} <small>{t("panes.originalHint")}</small></span>
            {info && <LightPreviewButton />}
          </div>
          <SourceView />
        </section>
        <section className="pane result">
          <Splitter
            axis="x"
            invert
            current={() => width(".pane.result") - (sidePanel ? 284 : 0)}
            min={300}
            max={() => window.innerWidth - width(".templates") - 420 - (sidePanel ? 284 : 0)}
            onChange={(px) => setLayout({ resultW: px })}
            onReset={() => setLayout({ resultW: null })}
            title={t("layout2.resizeTip")}
          />
          <div className="pane-title with-action">
            {t("panes.result")}
            {!editMode && !subsPanel && (
              <div className="btn-row">
                <button className={`small ${transcript ? "has-subs" : ""}`} onClick={() => set({ subsPanel: true, editMode: false })} title={t("subs.openTip")}>
                  CC {t("subs.title")}
                </button>
                <button className="small" onClick={() => set({ editMode: true, subsPanel: false })} title={t("layout.editTip")}>
                  ✎ {t("layout.edit")}
                </button>
              </div>
            )}
          </div>
          <div className="result-body">
            <PreviewCanvas />
            {editMode && <Inspector />}
            {subsPanel && <SubtitlesPanel />}
          </div>
        </section>
      </main>

      <div className="timeline-wrap">
        <Splitter
          axis="y"
          invert
          current={() => document.querySelector(".timeline")?.getBoundingClientRect().height ?? 150}
          min={130}
          max={() => Math.round(window.innerHeight * 0.45)}
          onChange={(px) => setLayout({ timelineH: px })}
          onReset={() => setLayout({ timelineH: null })}
          title={t("layout2.resizeTip")}
        />
        <Timeline />
      </div>
      {dragging && <div className="drop-hint">{t("app.dropHint")}</div>}
      <SettingsModal />
      <ShortcutsModal />
    </div>
  );
}

/** Alterna la vista previa ligera (proxy 540p) para videos pesados; la exportación usa el original. */
function LightPreviewButton() {
  const t = useT();
  const { active, state } = useProxy();
  return (
    <button
      className={`small ${active ? "on-toggle" : ""}`}
      disabled={state === "creating"}
      onClick={() => setLightPreview(!active)}
      title={t("proxy.lightTip")}
    >
      ⚡ {t("proxy.light")}
    </button>
  );
}
