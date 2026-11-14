import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { fitAspect } from "./core/crop";
import { roleAspect } from "./core/geometry";
import type { Encoder } from "./core/render/ffmpeg";
import { parseMemory, seedCrops, type MemoryFile } from "./core/template/memory";
import { DEFAULT_CROPS, PRESETS } from "./core/template/presets";
import type { NormRect, SourceCrops, SourceRole, Template, VideoInfo } from "./core/template/types";
import { getSettings } from "./settings";

export type RenderStatus =
  | { state: "idle" }
  | { state: "rendering"; progress: number; speed: string; output: string }
  | { state: "done"; output: string }
  | { state: "error"; message: string };

interface AppState {
  videoPath: string | null;
  videoSrc: string | null;
  info: VideoInfo | null;
  templates: Template[];
  templateId: string;
  /** Recortes de la plantilla activa (copia de trabajo de memory.templates[templateId]). */
  crops: SourceCrops;
  /** Recortes recordados por plantilla; se guarda en memory.json. */
  memory: MemoryFile;
  memoryLoaded: boolean;
  inPoint: number;
  outPoint: number;
  currentTime: number;
  playing: boolean;
  /** Encoders que funcionan en este equipo (detectados al arrancar). */
  encoders: Encoder[];
  render: RenderStatus;
  videoEl: HTMLVideoElement | null;
  /** Recorte seleccionado en el editor (recibe flechas del teclado). */
  selectedRole: SourceRole | null;

  loadVideo: (path: string, src: string, info: VideoInfo) => void;
  setTemplate: (id: string) => void;
  fitCrop: (role: SourceRole) => void;
  setCrop: (role: SourceRole, rect: NormRect) => void;
  /** Vuelve a los recortes de fábrica de un rol en la plantilla activa. */
  resetRole: (role: SourceRole) => void;
  /** Olvida los recortes guardados de una plantilla. */
  resetTemplate: (id: string) => void;
  /** Olvida los recortes guardados de todas las plantillas. */
  resetAllTemplates: () => void;
  loadMemory: () => Promise<void>;
  setInOut: (inPoint: number, outPoint: number) => void;
  set: (patch: Partial<AppState>) => void;
}

const locks = () => getSettings().editor.aspectLock;
const findTemplate = (s: AppState, id: string) => s.templates.find((t) => t.id === id) ?? s.templates[0];

/** Fija los recortes activos y los recuerda para la plantilla activa. */
function remember(s: AppState, crops: SourceCrops): Partial<AppState> {
  return { crops, memory: { ...s.memory, templates: { ...s.memory.templates, [s.templateId]: { crops } } } };
}

export const useApp = create<AppState>((set, get) => ({
  videoPath: null,
  videoSrc: null,
  info: null,
  templates: PRESETS,
  templateId: PRESETS[0].id,
  crops: DEFAULT_CROPS,
  memory: { templates: {} },
  memoryLoaded: false,
  inPoint: 0,
  outPoint: 0,
  currentTime: 0,
  playing: false,
  encoders: [],
  render: { state: "idle" },
  videoEl: null,
  selectedRole: null,

  loadVideo: (path, src, info) =>
    set((s) => {
      // Si la plantilla activa no tiene recortes guardados, adaptarlos ahora que conocemos el video.
      const saved = s.memory.templates[s.templateId]?.crops;
      return {
        videoPath: path,
        videoSrc: src,
        info,
        crops: saved ?? seedCrops(s.crops, findTemplate(s, s.templateId), locks(), info),
        inPoint: 0,
        outPoint: Math.min(info.duration, getSettings().editor.defaultClipLength),
        currentTime: 0,
        render: { state: "idle" },
      };
    }),
  setTemplate: (templateId) =>
    set((s) => {
      // Cada plantilla recuerda sus recortes; si nunca se editó, parte de los actuales.
      const saved = s.memory.templates[templateId]?.crops;
      const crops = saved ?? seedCrops(s.crops, findTemplate(s, templateId), locks(), s.info ?? undefined);
      return { templateId, crops, memory: { ...s.memory, lastTemplateId: templateId } };
    }),
  fitCrop: (role) =>
    set((s) => {
      const aspect = roleAspect(findTemplate(s, s.templateId), role);
      if (!aspect || !s.info) return {};
      return remember(s, { ...s.crops, [role]: fitAspect(s.crops[role], { vw: s.info.width, vh: s.info.height, aspect }) });
    }),
  setCrop: (role, rect) => set((s) => remember(s, { ...s.crops, [role]: rect })),
  resetRole: (role) =>
    set((s) => {
      const fresh = seedCrops(DEFAULT_CROPS, findTemplate(s, s.templateId), locks(), s.info ?? undefined);
      return remember(s, { ...s.crops, [role]: fresh[role] });
    }),
  resetTemplate: (id) =>
    set((s) => {
      const templates = { ...s.memory.templates };
      delete templates[id];
      const patch: Partial<AppState> = { memory: { ...s.memory, templates } };
      if (id === s.templateId) patch.crops = seedCrops(DEFAULT_CROPS, findTemplate(s, id), locks(), s.info ?? undefined);
      return patch;
    }),
  resetAllTemplates: () =>
    set((s) => ({
      memory: { ...s.memory, templates: {} },
      crops: seedCrops(DEFAULT_CROPS, findTemplate(s, s.templateId), locks(), s.info ?? undefined),
    })),
  loadMemory: async () => {
    const memory = parseMemory(await invoke("load_memory").catch(() => null));
    const s = get();
    const templateId = s.templates.some((t) => t.id === memory.lastTemplateId) ? memory.lastTemplateId! : s.templateId;
    const crops = memory.templates[templateId]?.crops ?? DEFAULT_CROPS;
    set({ memory, templateId, crops, memoryLoaded: true });
  },
  setInOut: (inPoint, outPoint) => set({ inPoint, outPoint }),
  set: (patch) => set(patch),
}));

export const useTemplate = () =>
  useApp((s) => s.templates.find((t) => t.id === s.templateId) ?? s.templates[0]);

export const fmtTime = (t: number) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${String(m).padStart(2, "0")}:${s.toFixed(1).padStart(4, "0")}`;
};

// Guardar memory.json cuando cambia la memoria (con retardo, y nunca antes de haberla leído).
let memoryTimer: ReturnType<typeof setTimeout> | undefined;
useApp.subscribe((s, prev) => {
  if (!s.memoryLoaded || s.memory === prev.memory) return;
  clearTimeout(memoryTimer);
  memoryTimer = setTimeout(() => {
    invoke("save_memory", { value: useApp.getState().memory }).catch((e) => console.error("save_memory", e));
  }, 400);
});
