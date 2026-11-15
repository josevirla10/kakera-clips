/**
 * Configuración del usuario. Se guarda en settings.json (carpeta de config de la app)
 * a través del backend; aquí solo vive el estado y los valores por defecto.
 */
import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import type { Encoder, Quality } from "./core/render/ffmpeg";
import type { SourceRole } from "./core/template/types";
import { useI18n } from "./i18n";
import { applyTheme, AUTO_THEME, THEMES, watchSystemTheme } from "./themes";

export interface Settings {
  general: {
    lang: string;
    /** Id de un tema de src/themes, o "auto" para seguir a Windows. */
    theme: string;
    /** Tamaño de la interfaz (zoom de la ventana): 1 = 100 %. */
    uiScale: number;
  };
  /** Tamaños de los paneles elegidos arrastrando sus bordes (null = automático). */
  layout: {
    sideW: number | null;
    resultW: number | null;
    timelineH: number | null;
  };
  editor: {
    aspectLock: Record<SourceRole, boolean>;
    snap: boolean;
    /** Multiplicador de la sensibilidad de la rueda (0.25–3). */
    wheelSensitivity: number;
    showSafeZones: boolean;
    /** Resolución de la vista previa: automática (según el tamaño en pantalla), alta (la del clip) o rendimiento (540×960). */
    previewQuality: "auto" | "high" | "performance";
    /** Duración inicial del clip al abrir un video, en segundos. */
    defaultClipLength: number;
  };
  export: {
    /** Preset de exportación elegido (ver core/render/presets.ts). */
    preset: string;
    encoder: Encoder | "auto";
    fps: "source" | 30 | 60;
    quality: Quality;
    audioBitrate: 128 | 192 | 320;
    outputDir: string | null;
    /** Si es false y hay carpeta, se guarda directamente sin preguntar. */
    askOutput: boolean;
    filePattern: string;
    revealAfter: boolean;
  };
  advanced: {
    ffmpegDir: string | null;
  };
  /** Subtítulos automáticos (whisper.cpp). */
  subtitles: {
    engine: "cpu" | "cuda";
    model: "base" | "small" | "medium";
    language: string;
  };
  /** Brand kit: logos guardados y @usuario ({handle} en los textos). */
  brand: {
    handle: string;
    logos: { asset: string; name: string }[];
    /** Usuario en cada red social (para los banners de redes). */
    socials: Partial<Record<string, string>>;
  };
}

export const DEFAULT_SETTINGS: Settings = {
  general: { lang: "es", theme: AUTO_THEME, uiScale: 1 },
  layout: { sideW: null, resultW: null, timelineH: null },
  editor: {
    aspectLock: { camera: true, gameplay: false },
    snap: true,
    wheelSensitivity: 1,
    showSafeZones: false,
    previewQuality: "auto",
    defaultClipLength: 30,
  },
  export: {
    preset: "best",
    encoder: "auto",
    fps: "source",
    quality: "balanced",
    audioBitrate: 192,
    outputDir: null,
    askOutput: true,
    filePattern: "{name}-{template}-{date}",
    revealAfter: false,
  },
  advanced: { ffmpegDir: null },
  brand: { handle: "", logos: [], socials: {} },
  subtitles: { engine: "cpu", model: "small", language: "auto" },
};

/** Mezcla lo guardado con los valores por defecto (tolera archivos viejos o incompletos). */
export function mergeSettings(saved: unknown): Settings {
  const s = (saved && typeof saved === "object" ? saved : {}) as Partial<Record<keyof Settings, object>>;
  const out = structuredClone(DEFAULT_SETTINGS);
  for (const section of Object.keys(out) as (keyof Settings)[]) {
    Object.assign(out[section], s[section] ?? {});
  }
  out.editor.aspectLock = { ...DEFAULT_SETTINGS.editor.aspectLock, ...out.editor.aspectLock };
  out.brand.socials = { ...(out.brand.socials ?? {}) };
  delete (out.general as Record<string, unknown>).accent; // opción antigua, reemplazada por los temas
  if (out.general.theme !== AUTO_THEME && !THEMES.some((t) => t.id === out.general.theme))
    out.general.theme = DEFAULT_SETTINGS.general.theme;
  return out;
}

/** Nombre de archivo a partir del patrón: {name} {template} {date} {time} {in} {out}. */
export function buildFileName(
  pattern: string,
  vars: { name: string; template: string; start: number; end: number; now?: Date },
): string {
  const d = vars.now ?? new Date();
  const p2 = (n: number) => String(n).padStart(2, "0");
  const secs = (t: number) => `${Math.floor(t / 60)}m${p2(Math.floor(t % 60))}s`;
  const map: Record<string, string> = {
    name: vars.name,
    template: vars.template,
    date: `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`,
    time: `${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`,
    in: secs(vars.start),
    out: secs(vars.end),
  };
  const name = (pattern.trim() || DEFAULT_SETTINGS.export.filePattern)
    .replace(/\{(\w+)\}/g, (m, k) => map[k] ?? m)
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .trim();
  return `${name || "clip"}.mp4`;
}

interface SettingsState {
  settings: Settings;
  loaded: boolean;
  open: boolean;
  load: () => Promise<void>;
  update: <K extends keyof Settings>(section: K, patch: Partial<Settings[K]>) => void;
  reset: () => void;
  setOpen: (open: boolean) => void;
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
function persist(s: Settings) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    invoke("save_settings", { value: s }).catch((e) => console.error("save_settings", e));
  }, 300);
}

export const UI_SCALES = [0.9, 1, 1.1, 1.25, 1.5, 1.75];

/** Zoom de toda la ventana (WebView2). En el navegador de pruebas se usa CSS zoom. */
function applyUiScale(scale: number) {
  const k = Math.min(2, Math.max(0.75, scale || 1));
  import("@tauri-apps/api/webview")
    .then(({ getCurrentWebview }) => getCurrentWebview().setZoom(k))
    .then(() => (document.documentElement.style.zoom = ""))
    .catch(() => (document.documentElement.style.zoom = String(k)));
}

/** Efectos secundarios de la configuración fuera de React (idioma, color, FFmpeg). */
function apply(s: Settings, prev?: Settings) {
  if (useI18n.getState().lang !== s.general.lang) useI18n.getState().setLang(s.general.lang);
  if (!prev || prev.general.uiScale !== s.general.uiScale) applyUiScale(s.general.uiScale);
  if (!prev || prev.general.theme !== s.general.theme) {
    applyTheme(s.general.theme);
    watchSystemTheme(s.general.theme);
  }
  if (!prev || prev.advanced.ffmpegDir !== s.advanced.ffmpegDir)
    invoke("set_ffmpeg_dir", { dir: s.advanced.ffmpegDir }).catch(() => {});
}

export const useSettings = create<SettingsState>((set, get) => ({
  settings: { ...DEFAULT_SETTINGS, general: { ...DEFAULT_SETTINGS.general, lang: useI18n.getState().lang } },
  loaded: false,
  open: false,
  load: async () => {
    const saved = await invoke<unknown>("load_settings").catch(() => null);
    const settings = mergeSettings(saved);
    // Primer arranque: respetar el idioma detectado del sistema.
    if (!saved) settings.general.lang = useI18n.getState().lang;
    apply(settings);
    set({ settings, loaded: true });
  },
  update: (section, patch) => {
    const prev = get().settings;
    const settings = { ...prev, [section]: { ...prev[section], ...patch } };
    apply(settings, prev);
    set({ settings });
    persist(settings);
  },
  reset: () => {
    const prev = get().settings;
    const settings = structuredClone(DEFAULT_SETTINGS);
    settings.general.lang = prev.general.lang;
    apply(settings, prev);
    set({ settings });
    persist(settings);
  },
  setOpen: (open) => set({ open }),
}));

/** Lectura directa sin suscripción (para lógica fuera de componentes). */
export const getSettings = () => useSettings.getState().settings;
