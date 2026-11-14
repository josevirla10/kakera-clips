import { create } from "zustand";
import { fitAspect } from "./core/crop";
import { roleAspect } from "./core/geometry";
import type { Encoder } from "./core/render/ffmpeg";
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
  crops: SourceCrops;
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
  setInOut: (inPoint: number, outPoint: number) => void;
  set: (patch: Partial<AppState>) => void;
}

export const useApp = create<AppState>((set) => ({
  videoPath: null,
  videoSrc: null,
  info: null,
  templates: PRESETS,
  templateId: PRESETS[0].id,
  crops: DEFAULT_CROPS,
  inPoint: 0,
  outPoint: 0,
  currentTime: 0,
  playing: false,
  encoders: [],
  render: { state: "idle" },
  videoEl: null,
  selectedRole: null,

  loadVideo: (path, src, info) =>
    set({
      videoPath: path,
      videoSrc: src,
      info,
      inPoint: 0,
      outPoint: Math.min(info.duration, getSettings().editor.defaultClipLength),
      currentTime: 0,
      render: { state: "idle" },
    }),
  setTemplate: (templateId) =>
    set((s) => {
      // Al cambiar de plantilla, los recortes con proporción bloqueada se adaptan a sus nuevos slots.
      const t = s.templates.find((x) => x.id === templateId);
      if (!t || !s.info) return { templateId };
      const crops = { ...s.crops };
      for (const role of Object.keys(crops) as SourceRole[]) {
        const aspect = roleAspect(t, role);
        if (aspect && getSettings().editor.aspectLock[role])
          crops[role] = fitAspect(crops[role], { vw: s.info.width, vh: s.info.height, aspect });
      }
      return { templateId, crops };
    }),
  fitCrop: (role) =>
    set((s) => {
      const t = s.templates.find((x) => x.id === s.templateId);
      const aspect = t && roleAspect(t, role);
      if (!aspect || !s.info) return {};
      return { crops: { ...s.crops, [role]: fitAspect(s.crops[role], { vw: s.info.width, vh: s.info.height, aspect }) } };
    }),
  setCrop: (role, rect) => set((s) => ({ crops: { ...s.crops, [role]: rect } })),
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
