import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useEffect, useState, type ReactNode } from "react";
import type { Encoder, Quality } from "../core/render/ffmpeg";
import { LOCALES, useI18n, useT, useTDynamic } from "../i18n";
import { buildFileName, UI_SCALES, useSettings } from "../settings";
import { AUTO_THEME, resolveTheme, THEMES, themeName, type Theme } from "../themes";
import { useApp } from "../store";
import { LogoThumb, pickAndImportLogo } from "./BrandAssets";
import { PLATFORMS } from "../core/social";
import { PlatformIcon } from "./PlatformIcon";
import { DownloadRow, LANGUAGES } from "./SubtitlesPanel";
import { ENGINE_SIZE, MODEL_SIZE } from "../whisper";
import { ENCODER_LABEL, refreshEncoders } from "./ExportPanel";

type Tab = "general" | "editor" | "export" | "brand" | "subs" | "advanced";
const TABS: { id: Tab; icon: string }[] = [
  { id: "general", icon: "⚙" },
  { id: "editor", icon: "▣" },
  { id: "export", icon: "⇪" },
  { id: "brand", icon: "★" },
  { id: "subs", icon: "CC" },
  { id: "advanced", icon: "⌘" },
];

export function SettingsModal() {
  const t = useT();
  const { open, setOpen, reset } = useSettings();
  const [tab, setTab] = useState<Tab>("general");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === ",") {
        e.preventDefault();
        setOpen(!useSettings.getState().open);
      } else if (e.key === "Escape" && useSettings.getState().open) {
        e.stopImmediatePropagation();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [setOpen]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="modal settings" role="dialog" aria-modal aria-label={t("settings.title")}>
        <nav className="settings-nav">
          <h2>{t("settings.title")}</h2>
          {TABS.map((x) => (
            <button key={x.id} className={tab === x.id ? "on" : ""} onClick={() => setTab(x.id)}>
              <span className="ico">{x.icon}</span>
              {t(`settings.tabs.${x.id}`)}
            </button>
          ))}
          <div className="nav-foot">
            <small>{t("settings.saved")}</small>
            <button className="small ghost" onClick={() => confirm(t("settings.resetConfirm")) && reset()}>
              {t("settings.reset")}
            </button>
          </div>
        </nav>
        <section className="settings-body">
          <button className="close" onClick={() => setOpen(false)} title={t("settings.close")}>✕</button>
          {tab === "general" && <GeneralTab />}
          {tab === "editor" && <EditorTab />}
          {tab === "export" && <ExportTab />}
          {tab === "brand" && <BrandTab />}
          {tab === "subs" && <SubsTab />}
          {tab === "advanced" && <AdvancedTab />}
        </section>
      </div>
    </div>
  );
}

function Row({ label, hint, children, stacked }: { label: string; hint?: ReactNode; children: ReactNode; stacked?: boolean }) {
  return (
    <div className={`row ${stacked ? "stacked" : ""}`}>
      <div className="row-label">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </div>
      <div className="row-control">{children}</div>
    </div>
  );
}

function Switch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button role="switch" aria-checked={checked} className={`switch ${checked ? "on" : ""}`} onClick={() => onChange(!checked)}>
      <i />
    </button>
  );
}

/** Miniatura de la interfaz pintada con los colores del tema. */
function ThemeMock({ theme }: { theme: Theme }) {
  const c = theme.colors;
  return (
    <div className="theme-mock" style={{ background: c.bg }}>
      <div className="side" style={{ background: c.panel }}>
        <i style={{ background: c.accent }} />
        <i style={{ background: c.line }} />
        <i style={{ background: c.line }} />
      </div>
      <div className="main">
        <div className="chips">
          <i style={{ background: c.cam }} />
          <i style={{ background: c.game }} />
        </div>
        <div className="btn" style={{ background: c["accent-gradient"] ?? c.accent }} />
      </div>
    </div>
  );
}

function GeneralTab() {
  const t = useT();
  const lang = useI18n((s) => s.lang);
  const g = useSettings((s) => s.settings.general);
  const update = useSettings((s) => s.update);
  return (
    <>
      <h3>{t("settings.tabs.general")}</h3>
      <Row label={t("settings.general.language")} hint={t("settings.general.languageHint")}>
        <select value={g.lang} onChange={(e) => update("general", { lang: e.target.value })}>
          {LOCALES.map((l) => (
            <option key={l.code} value={l.code}>{l.flag} {l.name}</option>
          ))}
        </select>
      </Row>
      <Row label={t("layout2.uiScale")} hint={t("layout2.uiScaleHint")}>
        <div className="segmented">
          {UI_SCALES.map((k) => (
            <button key={k} className={Math.abs(g.uiScale - k) < 0.001 ? "on" : ""} onClick={() => update("general", { uiScale: k })}>
              {Math.round(k * 100)}%
            </button>
          ))}
        </div>
      </Row>
      <Row label={t("layout2.panels")} hint={t("layout2.panelsHint")}>
        <button className="small" onClick={() => update("layout", { sideW: null, resultW: null, timelineH: null })}>
          ↺ {t("layout2.resetPanels")}
        </button>
      </Row>
      <Row label={t("settings.general.theme")} hint={t("settings.general.themeHint")} stacked>
        <div className="themes-grid">
          <button className={`theme-card ${g.theme === AUTO_THEME ? "on" : ""}`} onClick={() => update("general", { theme: AUTO_THEME })}>
            <div className="theme-mock auto">
              <ThemeMock theme={resolveTheme("medianoche")} />
              <ThemeMock theme={resolveTheme("claro")} />
            </div>
            <span>{t("settings.general.themeAuto")}</span>
          </button>
          {THEMES.map((th) => (
            <button key={th.id} className={`theme-card ${g.theme === th.id ? "on" : ""}`} onClick={() => update("general", { theme: th.id })}>
              <ThemeMock theme={th} />
              <span>{themeName(th, lang)}</span>
            </button>
          ))}
        </div>
      </Row>
    </>
  );
}

function EditorTab() {
  const t = useT();
  const e = useSettings((s) => s.settings.editor);
  const update = useSettings((s) => s.update);
  return (
    <>
      <h3>{t("settings.tabs.editor")}</h3>
      <Row label={t("settings.editor.aspectLock")}>
        <div className="stack">
          {(["camera", "gameplay"] as const).map((role) => (
            <label key={role} className="inline">
              <Switch checked={e.aspectLock[role]} onChange={(v) => update("editor", { aspectLock: { ...e.aspectLock, [role]: v } })} />
              {t(`roles.${role}`)}
            </label>
          ))}
        </div>
      </Row>
      <Row label={t("settings.editor.snap")} hint={t("settings.editor.snapHint")}>
        <Switch checked={e.snap} onChange={(v) => update("editor", { snap: v })} />
      </Row>
      <Row label={t("settings.editor.wheel")}>
        <div className="inline">
          <input
            type="range" min={0.25} max={3} step={0.25} value={e.wheelSensitivity}
            onChange={(ev) => update("editor", { wheelSensitivity: Number(ev.target.value) })}
          />
          <b className="num">×{e.wheelSensitivity.toFixed(2)}</b>
        </div>
      </Row>
      <Row label={t("settings.editor.previewQuality")} hint={t("settings.editor.previewQualityHint")}>
        <div className="segmented">
          {(["auto", "high", "performance"] as const).map((q) => (
            <button key={q} className={e.previewQuality === q ? "on" : ""} onClick={() => update("editor", { previewQuality: q })}>
              {t(q === "auto" ? "settings.editor.pqAuto" : q === "high" ? "settings.editor.pqHigh" : "settings.editor.pqPerformance")}
            </button>
          ))}
        </div>
      </Row>
      <Row label={t("settings.editor.safeZones")}>
        <Switch checked={e.showSafeZones} onChange={(v) => update("editor", { showSafeZones: v })} />
      </Row>
      <MemoryRow />
      <Row label={t("settings.editor.clipLength")}>
        <div className="inline">
          <input
            type="number" min={5} max={180} step={5} value={e.defaultClipLength}
            onChange={(ev) => update("editor", { defaultClipLength: Math.min(180, Math.max(5, Number(ev.target.value) || 30)) })}
          />
          <span className="muted">{t("settings.editor.seconds")}</span>
        </div>
      </Row>
    </>
  );
}

function MemoryRow() {
  const t = useT();
  const { memory, resetAllTemplates } = useApp();
  const count = Object.keys(memory.templates).length;
  return (
    <Row label={t("settings.editor.memory")} hint={t("settings.editor.memoryHint")}>
      <div className="inline">
        <span className="muted">{t("settings.editor.memoryCount", { count })}</span>
        <button className="small" disabled={!count} onClick={() => confirm(t("settings.editor.forgetConfirm")) && resetAllTemplates()}>
          {t("settings.editor.forgetAll")}
        </button>
      </div>
    </Row>
  );
}

function ExportTab() {
  const t = useT();
  const x = useSettings((s) => s.settings.export);
  const update = useSettings((s) => s.update);
  const encoders = useApp((s) => s.encoders);
  const example = buildFileName(x.filePattern, { name: "mi_stream", template: "split-cam-top", start: 754, end: 782 });

  const chooseFolder = async () => {
    const dir = await openDialog({ directory: true, multiple: false, defaultPath: x.outputDir ?? undefined });
    if (typeof dir === "string") update("export", { outputDir: dir });
  };

  return (
    <>
      <h3>{t("settings.tabs.export")}</h3>
      <Row label={t("settings.export.encoder")}>
        <select value={x.encoder} onChange={(e) => update("export", { encoder: e.target.value as Encoder | "auto" })}>
          <option value="auto">{t("settings.export.auto")}</option>
          {encoders.map((e) => (
            <option key={e} value={e}>{e === "libx264" ? t("export.cpu") : ENCODER_LABEL[e]}</option>
          ))}
        </select>
      </Row>
      <Row label={t("settings.export.fps")}>
        <select
          value={String(x.fps)}
          onChange={(e) => update("export", { fps: e.target.value === "source" ? "source" : (Number(e.target.value) as 30 | 60) })}
        >
          <option value="source">{t("settings.export.fpsSource")}</option>
          <option value="30">30 fps</option>
          <option value="60">60 fps</option>
        </select>
      </Row>
      <Row label={t("settings.export.quality")}>
        <div className="segmented">
          {(["small", "balanced", "high"] as Quality[]).map((q) => (
            <button key={q} className={x.quality === q ? "on" : ""} onClick={() => update("export", { quality: q })}>
              {t(q === "high" ? "settings.export.qualityHigh" : q === "balanced" ? "settings.export.qualityBalanced" : "settings.export.qualitySmall")}
            </button>
          ))}
        </div>
      </Row>
      <Row label={t("settings.export.audio")}>
        <div className="segmented">
          {([128, 192, 320] as const).map((b) => (
            <button key={b} className={x.audioBitrate === b ? "on" : ""} onClick={() => update("export", { audioBitrate: b })}>
              {b} kbps
            </button>
          ))}
        </div>
      </Row>
      <Row label={t("settings.export.folder")}>
        <div className="path-picker">
          <span className={`path ${x.outputDir ? "" : "muted"}`} title={x.outputDir ?? ""}>
            {x.outputDir ?? t("settings.export.folderDefault")}
          </span>
          <button className="small" onClick={chooseFolder}>{t("settings.export.choose")}</button>
          {x.outputDir && <button className="small ghost" onClick={() => update("export", { outputDir: null })}>{t("settings.export.clear")}</button>}
        </div>
      </Row>
      <Row label={t("settings.export.askOutput")} hint={t("settings.export.askOutputHint")}>
        <Switch checked={x.askOutput} onChange={(v) => update("export", { askOutput: v })} />
      </Row>
      <Row label={t("settings.export.pattern")} hint={t("settings.export.patternHint")}>
        <div className="stack">
          <input type="text" className="wide" value={x.filePattern} spellCheck={false} onChange={(e) => update("export", { filePattern: e.target.value })} />
          <small className="muted">{t("settings.export.example", { file: example })}</small>
        </div>
      </Row>
      <Row label={t("settings.export.reveal")}>
        <Switch checked={x.revealAfter} onChange={(v) => update("export", { revealAfter: v })} />
      </Row>
    </>
  );
}

function BrandTab() {
  const t = useT();
  const b = useSettings((s) => s.settings.brand);
  const update = useSettings((s) => s.update);
  return (
    <>
      <h3>{t("settings.tabs.brand")}</h3>
      <Row label={t("brand.handle")} hint={t("brand.handleHint")}>
        <input type="text" className="wide plain" value={b.handle} maxLength={60} placeholder="@tucanal" onChange={(e) => update("brand", { handle: e.target.value })} />
      </Row>
      <Row label={t("social.handles")} hint={t("social.handlesHint")} stacked>
        <div className="social-handles">
          {PLATFORMS.map((p) => (
            <label key={p.id} className="social-handle">
              <PlatformIcon id={p.id} size={18} />
              <span>{p.label}</span>
              <input
                type="text"
                className="plain"
                value={b.socials[p.id] ?? ""}
                maxLength={60}
                placeholder={p.id === "discord" ? "discord.gg/…" : p.id === "twitch" || p.id === "kick" ? "tucanal" : "@tucanal"}
                onChange={(e) => update("brand", { socials: { ...b.socials, [p.id]: e.target.value } })}
              />
            </label>
          ))}
        </div>
      </Row>
      <Row label={t("brand.logos")} hint={t("brand.logosHint")} stacked>
        <div className="brand-logos">
          {b.logos.map((l, i) => (
            <div key={l.asset} className="brand-logo">
              <LogoThumb asset={l.asset} size={72} />
              <input
                type="text"
                value={l.name}
                maxLength={40}
                onChange={(e) => update("brand", { logos: b.logos.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })}
              />
              <button className="small ghost" title={t("brand.remove")} onClick={() => update("brand", { logos: b.logos.filter((_, j) => j !== i) })}>✕</button>
            </div>
          ))}
          <button className="brand-add" onClick={() => pickAndImportLogo(t("brand.imageFiles")).catch(() => null)}>
            ＋<span>{t("brand.importImage")}</span>
          </button>
        </div>
      </Row>
    </>
  );
}

function SubsTab() {
  const t = useT();
  const td = useTDynamic();
  const s = useSettings((x) => x.settings.subtitles);
  const update = useSettings((x) => x.update);
  return (
    <>
      <h3>{t("settings.tabs.subs")}</h3>
      <p className="muted note" style={{ marginTop: 0 }}>{t("subs.about")}</p>
      <Row label={t("subs.engine")} hint={t("subs.engineHint")}>
        <div className="stack">
          <div className="segmented">
            {(["cpu", "cuda"] as const).map((e) => (
              <button key={e} className={s.engine === e ? "on" : ""} onClick={() => update("subtitles", { engine: e })}>
                {t(e === "cuda" ? "subs.engineCuda" : "subs.engineCpu")}
              </button>
            ))}
          </div>
          <DownloadRow id="engine:cpu" label={t("subs.engineCpu")} size={ENGINE_SIZE.cpu} />
          <DownloadRow id="engine:cuda" label={t("subs.engineCuda")} size={ENGINE_SIZE.cuda} />
        </div>
      </Row>
      <Row label={t("subs.model")} hint={t("subs.modelHint")}>
        <div className="stack">
          <div className="segmented">
            {(["base", "small", "medium"] as const).map((m) => (
              <button key={m} className={s.model === m ? "on" : ""} onClick={() => update("subtitles", { model: m })}>
                {td(`subs.model_${m}`, m)}
              </button>
            ))}
          </div>
          {(["base", "small", "medium"] as const).map((m) => (
            <DownloadRow key={m} id={`model:${m}`} label={td(`subs.model_${m}`, m)} size={MODEL_SIZE[m]} />
          ))}
        </div>
      </Row>
      <Row label={t("subs.language")}>
        <select value={s.language} onChange={(e) => update("subtitles", { language: e.target.value })}>
          {LANGUAGES.map((l) => (
            <option key={l} value={l}>{td(`subs.lang_${l}`, l)}</option>
          ))}
        </select>
      </Row>
    </>
  );
}

function AdvancedTab() {
  const t = useT();
  const td = useTDynamic();
  const a = useSettings((s) => s.settings.advanced);
  const update = useSettings((s) => s.update);
  const encoders = useApp((s) => s.encoders);
  const [test, setTest] = useState<{ busy: boolean; msg?: string; ok?: boolean }>({ busy: false });

  const runTest = async (dir = a.ffmpegDir) => {
    setTest({ busy: true });
    try {
      await invoke("set_ffmpeg_dir", { dir });
      const version = await invoke<string>("ffmpeg_version");
      await refreshEncoders();
      setTest({ busy: false, ok: true, msg: t("settings.advanced.ffmpegOk", { version }) });
    } catch (e) {
      setTest({ busy: false, ok: false, msg: td(`errors.${String(e)}`, String(e)) });
    }
  };

  const chooseFolder = async () => {
    const dir = await openDialog({ directory: true, multiple: false, defaultPath: a.ffmpegDir ?? undefined });
    if (typeof dir === "string") {
      update("advanced", { ffmpegDir: dir });
      runTest(dir);
    }
  };

  return (
    <>
      <h3>{t("settings.tabs.advanced")}</h3>
      <Row label={t("settings.advanced.ffmpeg")}>
        <div className="stack">
          <div className="path-picker">
            <span className={`path ${a.ffmpegDir ? "" : "muted"}`} title={a.ffmpegDir ?? ""}>
              {a.ffmpegDir ?? t("settings.advanced.ffmpegAuto")}
            </span>
            <button className="small" onClick={chooseFolder}>{t("settings.export.choose")}</button>
            {a.ffmpegDir && (
              <button className="small ghost" onClick={() => { update("advanced", { ffmpegDir: null }); runTest(null); }}>
                {t("settings.export.clear")}
              </button>
            )}
            <button className="small" disabled={test.busy} onClick={() => runTest()}>
              {test.busy ? t("settings.advanced.testing") : t("settings.advanced.test")}
            </button>
          </div>
          {test.msg && <small className={test.ok ? "ok" : "err"}>{test.msg}</small>}
          <small className="muted">
            {t("settings.advanced.encoders", { list: encoders.map((e) => (e === "libx264" ? "x264" : ENCODER_LABEL[e])).join(", ") })}
          </small>
        </div>
      </Row>
      <p className="muted note">{t("settings.advanced.configFile")}</p>
    </>
  );
}
