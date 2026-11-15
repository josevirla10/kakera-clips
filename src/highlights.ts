/** Estado de la detección de momentos destacados (análisis del audio del video abierto). */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { detectHighlights, SENSITIVITY_DB, type Highlight, type Sensitivity } from "./core/highlights";
import { useApp } from "./store";

/** Resolución del análisis: un valor de volumen cada medio segundo. */
export const LOUDNESS_STEP = 0.5;

interface HighlightsState {
  /** Video analizado (el análisis se descarta al abrir otro). */
  path: string | null;
  levels: number[] | null;
  analyzing: boolean;
  progress: number;
  error: string | null;
  sensitivity: Sensitivity;
  /** Duración del clip sugerido (s). */
  clipLen: number;
  items: Highlight[];
  analyze: () => Promise<void>;
  setSensitivity: (s: Sensitivity) => void;
  setClipLen: (n: number) => void;
}

const compute = (levels: number[], sensitivity: Sensitivity) =>
  detectHighlights(levels, LOUDNESS_STEP, { thresholdDb: SENSITIVITY_DB[sensitivity] }).sort((a, b) => a.time - b.time);

export const useHighlights = create<HighlightsState>((set, get) => ({
  path: null,
  levels: null,
  analyzing: false,
  progress: 0,
  error: null,
  sensitivity: "medium",
  clipLen: 30,
  items: [],
  analyze: async () => {
    const { videoPath, info } = useApp.getState();
    if (!videoPath || !info || get().analyzing) return;
    set({ analyzing: true, progress: 0, error: null });
    try {
      const levels = await invoke<number[]>("analyze_loudness", { path: videoPath, step: LOUDNESS_STEP, duration: info.duration });
      if (useApp.getState().videoPath !== videoPath) return;
      set({ path: videoPath, levels, items: compute(levels, get().sensitivity) });
    } catch (e) {
      set({ error: String(e) });
    } finally {
      set({ analyzing: false });
    }
  },
  setSensitivity: (sensitivity) => {
    const { levels } = get();
    set({ sensitivity, items: levels ? compute(levels, sensitivity) : [] });
  },
  setClipLen: (clipLen) => set({ clipLen }),
}));

let initialized = false;
export function initHighlights() {
  if (initialized) return;
  initialized = true;
  listen<number>("loudness-progress", (e) => useHighlights.setState({ progress: e.payload }));
  // Al abrir otro video, el análisis anterior ya no vale
  useApp.subscribe((s, prev) => {
    if (s.videoPath !== prev.videoPath && s.videoPath !== useHighlights.getState().path) {
      useHighlights.setState({ path: null, levels: null, items: [], error: null, progress: 0 });
    }
  });
}
