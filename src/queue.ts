/**
 * Cola de exportación: los trabajos se renderizan de uno en uno (FFmpeg ya usa la GPU/CPU a tope).
 * Cada trabajo guarda una copia de todo lo necesario (plantilla, recortes, tramo, preset),
 * así editar después no cambia lo que ya está en cola.
 *
 * Un trabajo con varios tramos (cortes de plantilla / zoom) renderiza cada tramo sin audio,
 * los une sin recomprimir y les pone el audio del original de una sola pieza (sin cortes de sonido).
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
import { audioJoinFilter, ffconcatVideos, snapToFrame, type Zoom } from "./core/segments";
import type { SourceCrops, Template, VideoInfo } from "./core/template/types";
import type { TextVars } from "./core/text";
import { getSettings } from "./settings";

export type JobStatus = "pending" | "preparing" | "rendering" | "done" | "error" | "cancelled";

/** Tramo de un trabajo con cortes: su propia plantilla, recortes y zoom. */
export interface JobSegment {
  start: number;
  end: number;
  template: Template;
  crops: SourceCrops;
  zoom?: Zoom;
}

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
  /** Si hay cortes o zoom: tramos a renderizar y unir. */
  segments?: JobSegment[];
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
    void pump();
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
    void pump();
  },
  clearFinished: () => set((s) => ({ jobs: s.jobs.filter((j) => !isFinished(j)) })),
  setOpen: (open) => set({ open }),
}));

function patch(id: string, p: Partial<Job>) {
  useQueue.setState((s) => ({ jobs: s.jobs.map((j) => (j.id === id ? { ...j, ...p } : j)) }));
}

let cancelling = false;

// --- Un render de FFmpeg como promesa (el backend avisa con eventos) ---
type Done = { ok: boolean; error?: string };
let pendingDone: ((r: Done) => void) | null = null;
let onProgress: ((p: number, speed: string) => void) | null = null;

function renderOnce(args: string[], duration: number, progress: (p: number, speed: string) => void): Promise<Done> {
  return new Promise((resolve) => {
    pendingDone = resolve;
    onProgress = progress;
    invoke("render_clip", { args, duration }).catch((e) => {
      pendingDone = null;
      onProgress = null;
      resolve({ ok: false, error: String(e) });
    });
  });
}

/** Ruta temporal para un archivo intermedio (el backend la crea vacía y FFmpeg la sobrescribe). */
const tempPath = (name: string) => invoke<string>("write_temp_file", { name, bytes: [] });

/** Argumentos de FFmpeg para renderizar [start, end] con una plantilla. */
async function buildArgs(job: Job, part: JobSegment, output: string, noAudio: boolean, tag: string): Promise<string[]> {
  const assets: Record<string, string> = {};
  for (const spec of requiredAssets(part.template)) {
    const bytes = await renderAssetPng(spec, job.vars);
    assets[spec.key] = await invoke<string>("write_temp_file", { name: `${job.id}-${tag}-${spec.key}.png`, bytes: Array.from(bytes) });
  }
  const preset = findPreset(job.presetId);
  const captions = job.captionWords?.length ? await buildCaptions(job, part, tag) : undefined;
  return buildRenderArgs({
    template: part.template,
    crops: part.crops,
    video: job.video,
    input: job.input,
    output,
    start: part.start,
    end: part.end,
    fps: job.fps,
    encoder: job.encoder,
    quality: job.quality,
    audioBitrate: job.audioBitrate,
    // Con tamaño objetivo el bitrate se calcula sobre la duración final (vale igual para cada tramo)
    bitrate: presetBitrate(preset, jobDuration(job), job.video.hasAudio ? job.audioBitrate : 0),
    outSize: outputSize(preset, part.template.canvas),
    assets,
    captions,
    zoom: part.zoom,
    noAudio,
  });
}

/** Arranca el siguiente trabajo pendiente si no hay ninguno en curso. */
async function pump() {
  const { jobs, currentId } = useQueue.getState();
  if (currentId) return;
  const job = jobs.find((j) => j.status === "pending");
  if (!job) return;
  useQueue.setState({ currentId: job.id });
  patch(job.id, { status: "preparing", progress: 0 });
  let result: Done = { ok: false };
  try {
    const parts = job.segments?.length ? job.segments : null;
    if (!parts) {
      const whole: JobSegment = { start: job.start, end: job.end, template: job.template, crops: job.crops };
      const args = await buildArgs(job, whole, job.output, false, "all");
      patch(job.id, { status: "rendering" });
      result = await renderOnce(args, job.end - job.start, (p, speed) => patch(job.id, { progress: p, speed }));
    } else {
      result = await renderSegments(job, parts);
    }
  } catch (err) {
    result = { ok: false, error: String(err) };
  }
  if (result.ok) patch(job.id, { status: "done", progress: 1 });
  else patch(job.id, cancelling ? { status: "cancelled" } : { status: "error", error: result.error || "" });
  cancelling = false;
  useQueue.setState({ currentId: null });
  const more = useQueue.getState().jobs.some((j) => j.status === "pending");
  // Abrir la carpeta solo al terminar la cola (no una ventana por clip)
  if (!more && result.ok && getSettings().export.revealAfter) revealItemInDir(job.output).catch(() => {});
  void pump();
}

/** Duración final del trabajo (sin los tramos quitados). */
const jobDuration = (job: Job) => (job.segments?.length ? job.segments.reduce((n, p) => n + (p.end - p.start), 0) : job.end - job.start);

/**
 * Renderiza cada tramo sin audio, los une sin recomprimir y añade el audio del original:
 * de una pieza si los tramos son seguidos, o cortado en los mismos puntos si se quitaron partes.
 */
async function renderSegments(job: Job, rawParts: JobSegment[]): Promise<Done> {
  // Cortes ajustados a fotogramas: así la duración de cada tramo de video es exacta y el audio no se desfasa
  const parts = rawParts
    .map((p) => ({ ...p, start: snapToFrame(p.start, job.start, job.fps), end: snapToFrame(p.end, job.start, job.fps) }))
    .filter((p) => p.end - p.start > 0.5 / job.fps);
  if (!parts.length) return { ok: false, error: "nothing_to_export" };
  const total = parts.reduce((n, p) => n + (p.end - p.start), 0);
  const contiguous = parts.every((p, i) => i === 0 || Math.abs(p.start - parts[i - 1].end) < 1e-6) && Math.abs(parts[0].start - job.start) < 1e-6;
  const JOIN = 0.03; // parte de la barra reservada para la unión final
  let doneSecs = 0;
  const files: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const secs = part.end - part.start;
    const file = await tempPath(`${job.id}-part${i}.mp4`);
    const args = await buildArgs(job, part, file, true, `p${i}`);
    patch(job.id, { status: "rendering" });
    const r = await renderOnce(args, secs, (p, speed) => patch(job.id, { progress: ((doneSecs + p * secs) / total) * (1 - JOIN), speed }));
    if (!r.ok || cancelling) return r.ok ? { ok: false } : r;
    doneSecs += secs;
    files.push(file);
  }
  const list = await invoke<string>("write_temp_file", {
    name: `${job.id}-parts.ffconcat`,
    bytes: Array.from(new TextEncoder().encode(ffconcatVideos(files))),
  });
  const args = ["-f", "concat", "-safe", "0", "-i", list];
  const span = parts[parts.length - 1].end - job.start;
  if (job.video.hasAudio) args.push("-ss", job.start.toFixed(3), "-t", span.toFixed(3), "-i", job.input);
  args.push("-map", "0:v:0");
  if (job.video.hasAudio) {
    if (contiguous) args.push("-map", "1:a:0?");
    else args.push("-filter_complex", audioJoinFilter(parts, job.start), "-map", "[aout]");
    args.push("-c:a", "aac", "-b:a", `${job.audioBitrate}k`);
  }
  args.push("-c:v", "copy", "-t", total.toFixed(3), "-movflags", "+faststart", job.output);
  return renderOnce(args, total, (p) => patch(job.id, { progress: 1 - JOIN + p * JOIN }));
}

/** Genera los PNG de cada estado de subtítulo del tramo y la lista ffconcat con sus duraciones. */
async function buildCaptions(job: Job, part: JobSegment, tag: string) {
  const words = job.captionWords!;
  const cfg = part.template.captions ?? DEFAULT_CAPTIONS;
  const cues = groupCues(words, cfg);
  const states = exportStates(words, cues, cfg.mode, part.start, part.end);
  const box = rectPx(part.template, cfg.layer.rect);
  const files = new Map<string, string>();
  const items: { file: string; duration: number }[] = [];
  for (const st of states) {
    const key = st.state ? `${st.state.cue}-${st.state.word}` : "blank";
    let file = files.get(key);
    if (!file) {
      const cue = st.state ? cues[st.state.cue] : null;
      const tokens = cue ? words.slice(cue.from, cue.to).map((w) => w.text) : [];
      const active = st.state && st.state.word >= 0 && cue ? st.state.word - cue.from : -1;
      const bytes = await renderCaptionPng(part.template, box.w, box.h, tokens, active);
      file = await invoke<string>("write_temp_file", { name: `${job.id}-${tag}-cap-${key}.png`, bytes: Array.from(bytes) });
      files.set(key, file);
    }
    items.push({ file, duration: st.end - st.start });
  }
  const list = await invoke<string>("write_temp_file", {
    name: `${job.id}-${tag}-captions.ffconcat`,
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
  listen<{ progress: number; speed: string }>("render-progress", (e) => onProgress?.(e.payload.progress, e.payload.speed));
  listen<{ ok: boolean; error?: string }>("render-done", (e) => {
    const resolve = pendingDone;
    pendingDone = null;
    onProgress = null;
    resolve?.(e.payload);
  });
}

/** Rutas que ya usan otros trabajos sin terminar (para no repetir nombre). */
export const reservedOutputs = () => useQueue.getState().jobs.filter((j) => !isFinished(j)).map((j) => j.output);
