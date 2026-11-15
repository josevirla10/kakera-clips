/**
 * Cola de exportación: los trabajos se renderizan de uno en uno (FFmpeg ya usa la GPU/CPU a tope).
 * Cada trabajo guarda una copia de todo lo necesario (plantilla, recortes, tramo, preset),
 * así editar después no cambia lo que ya está en cola.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { create } from "zustand";
import { renderAssetPng, renderCaptionPng } from "./core/preview/draw";
import { DEFAULT_CAPTIONS, exportStates, ffconcatList, groupCues, type Word } from "./core/captions";
import { rectPx } from "./core/geometry";
import { buildRenderArgs, requiredAssets, type Encoder, type Quality } from "./core/render/ffmpeg";
import { findPreset, outputSize, presetBitrate } from "./core/render/presets";
import type { SourceCrops, Template, VideoInfo } from "./core/template/types";
import type { TextVars } from "./core/text";
import { getSettings } from "./settings";

export type JobStatus = "pending" | "preparing" | "rendering" | "done" | "error" | "cancelled";

export interface Job {
  id: string;
  input: string;
  output: string;
  video: VideoInfo;
  template: Template;
  crops: SourceCrops;
  start: number;
  end: number;
  presetId: string;
  fps: number;
  encoder: Encoder;
  quality: Quality;
  audioBitrate: number;
  /** Variables de texto del clip ({title}). */
  vars: TextVars;
  /** Palabras de los subtítulos dentro del tramo (tiempos absolutos), si están activados. */
  captionWords?: Word[];
  status: JobStatus;
  progress: number;
  speed: string;
  error?: string;
}

export type JobDraft = Omit<Job, "id" | "status" | "progress" | "speed" | "error">;

interface QueueState {
  jobs: Job[];
  open: boolean;
  currentId: string | null;
  add: (drafts: JobDraft[]) => void;
  remove: (id: string) => void;
  cancel: (id: string) => void;
  retry: (id: string) => void;
  clearFinished: () => void;
  setOpen: (open: boolean) => void;
}

let seq = 0;
const FINISHED: JobStatus[] = ["done", "error", "cancelled"];
export const isFinished = (j: Job) => FINISHED.includes(j.status);

export const useQueue = create<QueueState>((set, get) => ({
  jobs: [],
  open: false,
  currentId: null,
  add: (drafts) => {
    set((s) => ({
      jobs: [...s.jobs, ...drafts.map((d) => ({ ...d, id: `job-${Date.now()}-${++seq}`, status: "pending" as const, progress: 0, speed: "" }))],
    }));
    pump();
  },
  remove: (id) => {
    if (get().currentId === id) return;
    set((s) => ({ jobs: s.jobs.filter((j) => j.id !== id) }));
  },
  cancel: (id) => {
    const job = get().jobs.find((j) => j.id === id);
    if (!job) return;
    if (id === get().currentId) {
      cancelling = true;
      invoke("cancel_render").catch(() => {});
    } else if (job.status === "pending") {
      patch(id, { status: "cancelled" });
    }
  },
  retry: (id) => {
    patch(id, { status: "pending", progress: 0, speed: "", error: undefined });
    pump();
  },
  clearFinished: () => set((s) => ({ jobs: s.jobs.filter((j) => !isFinished(j)) })),
  setOpen: (open) => set({ open }),
}));

function patch(id: string, p: Partial<Job>) {
  useQueue.setState((s) => ({ jobs: s.jobs.map((j) => (j.id === id ? { ...j, ...p } : j)) }));
}

let cancelling = false;

/** Arranca el siguiente trabajo pendiente si no hay ninguno en curso. */
async function pump() {
  const { jobs, currentId } = useQueue.getState();
  if (currentId) return;
  const job = jobs.find((j) => j.status === "pending");
  if (!job) return;
  useQueue.setState({ currentId: job.id });
  patch(job.id, { status: "preparing", progress: 0 });
  try {
    const assets: Record<string, string> = {};
    for (const spec of requiredAssets(job.template)) {
      const bytes = await renderAssetPng(spec, job.vars);
      assets[spec.key] = await invoke<string>("write_temp_file", {
        name: `${job.id}-${spec.key}.png`,
        bytes: Array.from(bytes),
      });
    }
    const preset = findPreset(job.presetId);
    const duration = job.end - job.start;
    const captions = job.captionWords?.length ? await buildCaptions(job) : undefined;
    const args = buildRenderArgs({
      template: job.template,
      crops: job.crops,
      video: job.video,
      input: job.input,
      output: job.output,
      start: job.start,
      end: job.end,
      fps: job.fps,
      encoder: job.encoder,
      quality: job.quality,
      audioBitrate: job.audioBitrate,
      bitrate: presetBitrate(preset, duration, job.video.hasAudio ? job.audioBitrate : 0),
      outSize: outputSize(preset, job.template.canvas),
      assets,
      captions,
    });
    patch(job.id, { status: "rendering" });
    await invoke("render_clip", { args, duration });
  } catch (err) {
    patch(job.id, { status: "error", error: String(err) });
    useQueue.setState({ currentId: null });
    pump();
  }
}

/** Genera los PNG de cada estado de subtítulo y la lista ffconcat con sus duraciones. */
async function buildCaptions(job: Job) {
  const words = job.captionWords!;
  const cfg = job.template.captions ?? DEFAULT_CAPTIONS;
  const cues = groupCues(words, cfg);
  const states = exportStates(words, cues, cfg.mode, job.start, job.end);
  const box = rectPx(job.template, cfg.layer.rect);
  const files = new Map<string, string>();
  const items: { file: string; duration: number }[] = [];
  for (const st of states) {
    const key = st.state ? `${st.state.cue}-${st.state.word}` : "blank";
    let file = files.get(key);
    if (!file) {
      const cue = st.state ? cues[st.state.cue] : null;
      const tokens = cue ? words.slice(cue.from, cue.to).map((w) => w.text) : [];
      const active = st.state && st.state.word >= 0 && cue ? st.state.word - cue.from : -1;
      const bytes = await renderCaptionPng(job.template, box.w, box.h, tokens, active);
      file = await invoke<string>("write_temp_file", { name: `${job.id}-cap-${key}.png`, bytes: Array.from(bytes) });
      files.set(key, file);
    }
    items.push({ file, duration: st.end - st.start });
  }
  const list = await invoke<string>("write_temp_file", {
    name: `${job.id}-captions.ffconcat`,
    bytes: Array.from(new TextEncoder().encode(ffconcatList(items))),
  });
  return { list, x: box.x, y: box.y };
}

let initialized = false;

/**
 * Escucha los eventos del backend. Idempotente: React (StrictMode) ejecuta los efectos dos veces
 * en desarrollo, y un segundo listener contaría cada fin de render dos veces.
 */
export function initQueue() {
  if (initialized) return;
  initialized = true;
  listen<{ progress: number; speed: string }>("render-progress", (e) => {
    const id = useQueue.getState().currentId;
    const job = useQueue.getState().jobs.find((j) => j.id === id);
    if (job?.status === "rendering") patch(job.id, { progress: e.payload.progress, speed: e.payload.speed });
  });
  listen<{ ok: boolean; error?: string }>("render-done", (e) => {
    const id = useQueue.getState().currentId;
    const job = useQueue.getState().jobs.find((j) => j.id === id);
    // Solo cuenta si de verdad hay un trabajo exportando (nunca uno que aún se prepara)
    if (!id || job?.status !== "rendering") return;
    if (e.payload.ok) patch(id, { status: "done", progress: 1 });
    else patch(id, cancelling ? { status: "cancelled" } : { status: "error", error: e.payload.error || "" });
    cancelling = false;
    useQueue.setState({ currentId: null });
    const more = useQueue.getState().jobs.some((j) => j.status === "pending");
    // Abrir la carpeta solo al terminar la cola (no una ventana por clip)
    if (!more && e.payload.ok && job && getSettings().export.revealAfter) revealItemInDir(job.output).catch(() => {});
    pump();
  });
}

/** Rutas que ya usan otros trabajos sin terminar (para no repetir nombre). */
export const reservedOutputs = () => useQueue.getState().jobs.filter((j) => !isFinished(j)).map((j) => j.output);
