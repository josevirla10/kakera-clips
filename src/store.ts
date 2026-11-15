import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { fitAspect } from "./core/crop";
import { roleAspect } from "./core/geometry";
import type { Encoder } from "./core/render/ffmpeg";
import {
  buildTemplates,
  duplicateTemplate,
  EMPTY_LIBRARY,
  isPreset,
  parseLibrary,
  putTemplate,
  removeTemplate,
  type LibraryFile,
} from "./core/template/library";
import { parseMemory, seedCrops, type MemoryFile } from "./core/template/memory";
import { DEFAULT_CROPS, PRESETS } from "./core/template/presets";
import type { Word } from "./core/captions";
import type { NormRect, SourceCrops, SourceRole, Template, VideoInfo } from "./core/template/types";
import { getSettings } from "./settings";

const HISTORY_LIMIT = 100;

interface AppState {
  videoPath: string | null;
  videoSrc: string | null;
  info: VideoInfo | null;
  /** Lista visible (derivada de `library`): presets con cambios + propias. */
  templates: Template[];
  /** Diseños editados y plantillas propias; se guarda en templates.json. */
  library: LibraryFile;
  templateId: string;
  /** Recortes de la plantilla activa (copia de trabajo de memory.templates[templateId]). */
  crops: SourceCrops;
  /** Recortes recordados por plantilla; se guarda en memory.json. */
  memory: MemoryFile;
  /** No se guarda nada en disco hasta haber leído los archivos (evita pisarlos). */
  persistLoaded: boolean;
  inPoint: number;
  outPoint: number;
  currentTime: number;
  playing: boolean;
  /** Encoders que funcionan en este equipo (detectados al arrancar). */
  encoders: Encoder[];
  videoEl: HTMLVideoElement | null;
  /** Recorte seleccionado en el editor (recibe flechas del teclado). */
  selectedRole: SourceRole | null;

  /** Transcripción del video abierto (tiempos absolutos). */
  transcript: { language: string; words: Word[]; path: string } | null;
  /** Mostrar/exportar los subtítulos. */
  showCaptions: boolean;
  /** Panel de subtítulos abierto. */
  subsPanel: boolean;
  /** Título del clip: rellena {title} en los textos de la plantilla. */
  clipTitle: string;
  /** Modo "Editar diseño" sobre el 9:16. */
  editMode: boolean;
  selectedLayer: string | null;
  past: LibraryFile[];
  future: LibraryFile[];
  historyKey: string | null;

  loadVideo: (path: string, src: string, info: VideoInfo) => void;
  setTemplate: (id: string) => void;
  fitCrop: (role: SourceRole) => void;
  setCrop: (role: SourceRole, rect: NormRect) => void;
  /** Vuelve a los recortes de fábrica de un rol en la plantilla activa. */
  resetRole: (role: SourceRole) => void;
  /** Vuelve una plantilla a fábrica: olvida sus recortes y, si es de fábrica, su diseño editado. */
  resetTemplate: (id: string) => void;
  /** Olvida los recortes guardados de todas las plantillas. */
  resetAllTemplates: () => void;
  loadPersisted: () => Promise<void>;
  setInOut: (inPoint: number, outPoint: number) => void;
  set: (patch: Partial<AppState>) => void;

  /**
   * Guarda una versión editada de una plantilla. Cambios seguidos con la misma `historyKey`
   * (un arrastre, un deslizador) cuentan como un solo paso de deshacer.
   */
  updateTemplate: (t: Template, historyKey: string) => void;
  undo: () => void;
  redo: () => void;
  duplicateTemplate: (id: string, name: string) => void;
  /** Añade una plantilla (p. ej. importada de .kclip) como propia, con id nuevo, y la activa. */
  addCustomTemplate: (t: Template) => void;
  deleteTemplate: (id: string) => void;
}

const locks = () => getSettings().editor.aspectLock;
const findTemplate = (s: AppState, id: string) => s.templates.find((t) => t.id === id) ?? s.templates[0];

/** Fija los recortes activos y los recuerda para la plantilla activa. */
function remember(s: AppState, crops: SourceCrops): Partial<AppState> {
  return { crops, memory: { ...s.memory, templates: { ...s.memory.templates, [s.templateId]: { crops } } } };
}

/** Cambia la biblioteca recalculando la lista visible y manteniendo válidos plantilla y slot. */
function withLibrary(s: AppState, library: LibraryFile): Partial<AppState> {
  const templates = buildTemplates(library);
  const patch: Partial<AppState> = { library, templates };
  const active = templates.find((t) => t.id === s.templateId);
  if (!active) {
    patch.templateId = templates[0].id;
    patch.selectedLayer = null;
  } else if (s.selectedLayer && ![...active.slots, ...active.images, ...active.texts].some((l) => l.id === s.selectedLayer)) {
    patch.selectedLayer = null;
  }
  return patch;
}

export const useApp = create<AppState>((set, get) => ({
  videoPath: null,
  videoSrc: null,
  info: null,
  templates: PRESETS,
  library: EMPTY_LIBRARY,
  templateId: PRESETS[0].id,
  crops: DEFAULT_CROPS,
  memory: { templates: {} },
  persistLoaded: false,
  inPoint: 0,
  outPoint: 0,
  currentTime: 0,
  playing: false,
  encoders: [],
  videoEl: null,
  selectedRole: null,
  clipTitle: "",
  transcript: null,
  showCaptions: true,
  subsPanel: false,
  editMode: false,
  selectedLayer: null,
  past: [],
  future: [],
  historyKey: null,

  loadVideo: (path, src, info) =>
    set((s) => {
      // Si la plantilla activa no tiene recortes guardados, adaptarlos ahora que conocemos el video.
      const saved = s.memory.templates[s.templateId]?.crops;
      return {
        videoPath: path,
        videoSrc: src,
        info,
        transcript: s.transcript?.path === path ? s.transcript : null,
        crops: saved ?? seedCrops(s.crops, findTemplate(s, s.templateId), locks(), info),
        inPoint: 0,
        outPoint: Math.min(info.duration, getSettings().editor.defaultClipLength),
        currentTime: 0,
      };
    }),
  setTemplate: (templateId) =>
    set((s) => {
      // Cada plantilla recuerda sus recortes; si nunca se editó, parte de los actuales.
      const saved = s.memory.templates[templateId]?.crops;
      const crops = saved ?? seedCrops(s.crops, findTemplate(s, templateId), locks(), s.info ?? undefined);
      return { templateId, crops, selectedLayer: null, memory: { ...s.memory, lastTemplateId: templateId } };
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
      const memTemplates = { ...s.memory.templates };
      delete memTemplates[id];
      let patch: Partial<AppState> = { memory: { ...s.memory, templates: memTemplates } };
      if (isPreset(id) && s.library.overrides[id]) {
        patch = { ...patch, ...withLibrary(s, removeTemplate(s.library, id)), past: [...s.past, s.library].slice(-HISTORY_LIMIT), future: [], historyKey: null };
      }
      if (id === s.templateId) {
        const t = (patch.templates ?? s.templates).find((x) => x.id === id) ?? findTemplate(s, id);
        patch.crops = seedCrops(DEFAULT_CROPS, t, locks(), s.info ?? undefined);
      }
      return patch;
    }),
  resetAllTemplates: () =>
    set((s) => ({
      memory: { ...s.memory, templates: {} },
      crops: seedCrops(DEFAULT_CROPS, findTemplate(s, s.templateId), locks(), s.info ?? undefined),
    })),
  loadPersisted: async () => {
    const [rawMem, rawLib] = await Promise.all([
      invoke("load_memory").catch(() => null),
      invoke("load_templates").catch(() => null),
    ]);
    const memory = parseMemory(rawMem);
    const library = parseLibrary(rawLib);
    const templates = buildTemplates(library);
    const templateId = templates.some((t) => t.id === memory.lastTemplateId) ? memory.lastTemplateId! : templates[0].id;
    const crops = memory.templates[templateId]?.crops ?? DEFAULT_CROPS;
    set({ memory, library, templates, templateId, crops, persistLoaded: true });
  },
  setInOut: (inPoint, outPoint) => set({ inPoint, outPoint }),
  set: (patch) => set(patch),

  updateTemplate: (t, historyKey) =>
    set((s) => {
      const sameStep = historyKey === s.historyKey;
      return {
        ...withLibrary(s, putTemplate(s.library, t)),
        past: sameStep ? s.past : [...s.past, s.library].slice(-HISTORY_LIMIT),
        future: [],
        historyKey,
      };
    }),
  undo: () =>
    set((s) => {
      const prev = s.past[s.past.length - 1];
      if (!prev) return {};
      return { ...withLibrary(s, prev), past: s.past.slice(0, -1), future: [s.library, ...s.future], historyKey: null };
    }),
  redo: () =>
    set((s) => {
      const next = s.future[0];
      if (!next) return {};
      return { ...withLibrary(s, next), past: [...s.past, s.library], future: s.future.slice(1), historyKey: null };
    }),
  duplicateTemplate: (id, name) =>
    set((s) => {
      const source = findTemplate(s, id);
      const { lib, id: newId } = duplicateTemplate(s.library, source, name);
      // La copia hereda los recortes de la original
      const crops = s.memory.templates[id]?.crops ?? s.crops;
      return {
        ...withLibrary(s, lib),
        templateId: newId,
        crops,
        selectedLayer: null,
        memory: { ...s.memory, lastTemplateId: newId, templates: { ...s.memory.templates, [newId]: { crops } } },
        past: [...s.past, s.library].slice(-HISTORY_LIMIT),
        future: [],
        historyKey: null,
      };
    }),
  addCustomTemplate: (t) =>
    set((s) => {
      const { lib, id } = duplicateTemplate(s.library, t, t.name);
      const crops = s.crops;
      return {
        ...withLibrary(s, lib),
        templateId: id,
        selectedLayer: null,
        memory: { ...s.memory, lastTemplateId: id },
        crops: seedCrops(crops, t, locks(), s.info ?? undefined),
        past: [...s.past, s.library].slice(-HISTORY_LIMIT),
        future: [],
        historyKey: null,
      };
    }),
  deleteTemplate: (id) => {
    if (isPreset(id)) return;
    const s = get();
    const idx = s.templates.findIndex((t) => t.id === id);
    const patch = withLibrary(s, removeTemplate(s.library, id));
    const memTemplates = { ...s.memory.templates };
    delete memTemplates[id];
    set({ ...patch, memory: { ...s.memory, templates: memTemplates }, past: [...s.past, s.library].slice(-HISTORY_LIMIT), future: [], historyKey: null });
    if (id === s.templateId) {
      const list = get().templates;
      get().setTemplate(list[Math.max(0, Math.min(idx - 1, list.length - 1))].id);
    }
  },
}));

export const useTemplate = () =>
  useApp((s) => s.templates.find((t) => t.id === s.templateId) ?? s.templates[0]);

export const fmtTime = (t: number) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${String(m).padStart(2, "0")}:${s.toFixed(1).padStart(4, "0")}`;
};

/** Guarda en disco con retardo cuando cambia `pick(state)` (y nunca antes de haber leído). */
function persistOnChange<T>(pick: (s: AppState) => T, command: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  useApp.subscribe((s, prev) => {
    if (!s.persistLoaded || pick(s) === pick(prev)) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      invoke(command, { value: pick(useApp.getState()) }).catch((e) => console.error(command, e));
    }, 400);
  });
}
persistOnChange((s) => s.memory, "save_memory");
persistOnChange((s) => s.library, "save_templates");
