/**
 * Subtítulos automáticos: estado del motor/modelos de whisper.cpp, descargas y transcripción.
 * Todo corre en el backend (src-tauri/src/whisper.rs); aquí solo el estado para la interfaz.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import type { Word } from "./core/captions";
import { getSettings } from "./settings";
import { useApp } from "./store";

export type EngineId = "cpu" | "cuda";
export type ModelId = "base" | "small" | "medium";

/** Tamaños aproximados de descarga (MB) para mostrarlos antes de descargar. */
export const ENGINE_SIZE: Record<EngineId, number> = { cpu: 9, cuda: 285 };
export const MODEL_SIZE: Record<ModelId, number> = { base: 57, small: 190, medium: 540 };

interface Progress {
  received: number;
  total: number;
}

interface WhisperState {
  engines: EngineId[];
  models: ModelId[];
  downloads: Record<string, Progress>;
  errors: Record<string, string>;
  transcribing: boolean;
  progress: number;
  error: string | null;
  refresh: () => Promise<void>;
  download: (id: string) => Promise<void>;
  cancel: (id: string) => void;
  remove: (id: string) => Promise<void>;
  transcribe: () => Promise<void>;
}

export const useWhisper = create<WhisperState>((set, get) => ({
  engines: [],
  models: [],
  downloads: {},
  errors: {},
  transcribing: false,
  progress: 0,
  error: null,
  refresh: async () => {
    const s = await invoke<{ engines: EngineId[]; models: ModelId[] }>("whisper_status").catch(() => ({ engines: [], models: [] }));
    set({ engines: s.engines, models: s.models });
  },
  download: async (id) => {
    set((s) => ({ downloads: { ...s.downloads, [id]: { received: 0, total: 0 } }, errors: { ...s.errors, [id]: "" } }));
    try {
      await invoke("whisper_download", { id });
    } catch (e) {
      set((s) => {
        const downloads = { ...s.downloads };
        delete downloads[id];
        return { downloads, errors: { ...s.errors, [id]: String(e) } };
      });
    }
  },
  cancel: (id) => void invoke("whisper_cancel_download", { id }),
  remove: async (id) => {
    await invoke("whisper_delete", { id }).catch(() => {});
    await get().refresh();
  },
  transcribe: async () => {
    const app = useApp.getState();
    const sub = getSettings().subtitles;
    if (!app.videoPath || !app.info) return;
    const { engines } = get();
    // Usa la GPU si está instalada y elegida; si no, la CPU
    const engine = sub.engine === "cuda" && engines.includes("cuda") ? "cuda" : engines.includes("cpu") ? "cpu" : engines[0];
    set({ transcribing: true, progress: 0, error: null });
    try {
      const r = await invoke<{ language: string; words: Word[] }>("transcribe", {
        input: app.videoPath,
        start: app.inPoint,
        end: app.outPoint,
        engine,
        model: sub.model,
        language: sub.language,
      });
      // Tiempos absolutos dentro del video (así sobreviven a mover entrada/salida)
      const words = r.words.map((w) => ({ ...w, start: w.start + app.inPoint, end: w.end + app.inPoint }));
      app.set({ transcript: { language: r.language, words, path: app.videoPath }, showCaptions: true });
    } catch (e) {
      set({ error: String(e) });
    } finally {
      set({ transcribing: false });
    }
  },
}));

let initialized = false;
/** Escucha los eventos del backend una sola vez. */
export function initWhisper() {
  if (initialized) return;
  initialized = true;
  listen<{ id: string; received: number; total: number }>("whisper-download", (e) =>
    useWhisper.setState((s) => ({ downloads: { ...s.downloads, [e.payload.id]: { received: e.payload.received, total: e.payload.total } } })),
  );
  listen<{ id: string; ok: boolean; error?: string }>("whisper-download-done", (e) => {
    useWhisper.setState((s) => {
      const downloads = { ...s.downloads };
      delete downloads[e.payload.id];
      const err = e.payload.ok || e.payload.error === "cancelled" ? "" : e.payload.error || "";
      return { downloads, errors: { ...s.errors, [e.payload.id]: err } };
    });
    useWhisper.getState().refresh();
  });
  listen<number>("transcribe-progress", (e) => useWhisper.setState({ progress: e.payload }));
  useWhisper.getState().refresh();
}
