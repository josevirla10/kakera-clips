import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import "./App.css";
import logo from "./assets/logo.png";
import { ExportPanel, refreshEncoders } from "./components/ExportPanel";
import { Inspector } from "./components/Inspector";
import { SubtitlesPanel } from "./components/SubtitlesPanel";
import { initWhisper } from "./whisper";
import { initProxy } from "./proxy";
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
  /** Errores del backend llegan como "codigo" o "codigo:detalle". */
  const errorText = (raw: string) => {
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
    useSettings.getState().load().then(() => {
      useApp.getState().loadPersisted();
      refreshEncoders();
    });
  }, []);

  useEffect(() => {
    const un = getCurrentWebview().onDragDropEvent((e) => {
      if (e.payload.type === "over" || e.payload.type === "enter") setDragging(true);
      else if (e.payload.type === "leave") setDragging(false);
      else if (e.payload.type === "drop") {
        setDragging(false);
        const file = e.payload.paths.find((p) => VIDEO_EXT.includes(p.split(".").pop()!.toLowerCase()));
        if (file) load(file);
      }
    });
    return () => void un.then((f) => f());
  }, []);

  return (
    <div className={`app ${dragging ? "dragging" : ""}`}>
      <header className="topbar">
        <div className="brand">
          <img className="logo" src={logo} alt="" /> Kakera <b>Clips</b>
        </div>
        <button onClick={pick}>{t("app.openVideo")}</button>
        {info && videoPath && (
          <span className="file-meta" title={videoPath}>
            {videoPath.replace(/^.*[\\/]/, "")} · {info.width}×{info.height} · {Math.round(info.fps)} fps · {info.codec}
          </span>
        )}
        {error && <span className="status err" title={errorText(error)}>{errorText(error)}</span>}
        <div className="spacer" />
        <ExportPanel />
        <button className="icon-btn" onClick={() => openSettings(true)} title={t("settings.open")} aria-label={t("settings.title")}>
          ⚙
        </button>
      </header>

      <TemplatePicker />

      <main className={`workspace ${editMode || subsPanel ? "editing" : ""}`}>
        <section className="pane">
          <div className="pane-title">{t("panes.original")} <small>{t("panes.originalHint")}</small></div>
          <SourceView />
        </section>
        <section className="pane result">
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

      <Timeline />
      {dragging && <div className="drop-hint">{t("app.dropHint")}</div>}
      <SettingsModal />
    </div>
  );
}
