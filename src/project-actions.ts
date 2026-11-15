/**
 * Proyectos: guardar/abrir `.kproj`, recientes, autoguardado de la sesión y aviso de cambios sin guardar.
 * El formato (puro, versionado) está en core/project.ts.
 */
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { create } from "zustand";
import { buildProject, parseProject, projectFileName, pushRecent, usedTemplateIds, type ProjectData, type ProjectError } from "./core/project";
import type { VideoInfo } from "./core/template/types";
import { useApp } from "./store";

export const VIDEO_EXT = ["mp4", "mov", "mkv", "webm", "m4v"];
export const PROJECT_EXT = "kproj";

interface ProjectState {
  /** Archivo del proyecto abierto/guardado (null = sin guardar). */
  path: string | null;
  dirty: boolean;
  recent: string[];
  /** Sesión autoguardada que se puede recuperar al arrancar. */
  restoreOffer: { data: ProjectData; path: string | null } | null;
}

export const useProject = create<ProjectState>(() => ({ path: null, dirty: false, recent: [], restoreOffer: null }));

/** Mientras se aplica un proyecto no cuentan los cambios ni se autoguarda. */
let applying = false;

/** Estado actual del clip como datos de proyecto. */
export function snapshotProject(): ProjectData | null {
  const s = useApp.getState();
  if (!s.videoPath) return null;
  const base = { templateId: s.templateId, baseTemplateId: s.baseTemplateId, cuts: s.cuts };
  const ids = usedTemplateIds(base);
  const crops: ProjectData["crops"] = {};
  for (const id of ids) {
    const c = id === s.templateId ? s.crops : s.memory.templates[id]?.crops;
    if (c) crops[id] = c;
  }
  return {
    videoPath: s.videoPath,
    inPoint: s.inPoint,
    outPoint: s.outPoint,
    templateId: s.templateId,
    templates: s.templates.filter((t) => ids.includes(t.id)),
    crops,
    clipTitle: s.clipTitle,
    cuts: s.cuts,
    baseTemplateId: s.baseTemplateId,
    baseZoom: s.baseZoom,
    baseRemoved: s.baseRemoved,
    baseRemovedAuto: s.baseRemovedAuto,
    transcript: s.transcript ? { language: s.transcript.language, words: s.transcript.words } : null,
    showCaptions: s.showCaptions,
  };
}

function rememberRecent(path: string) {
  const recent = pushRecent(useProject.getState().recent, path);
  useProject.setState({ recent });
  useApp.getState().set({ memory: { ...useApp.getState().memory, recentProjects: recent } });
}

/** Guarda el proyecto (pide ruta la primera vez o con "Guardar como"). Devuelve la ruta o null. */
export async function saveProject(saveAs: boolean, filterName: string): Promise<string | null> {
  const data = snapshotProject();
  if (!data) return null;
  let path = saveAs ? null : useProject.getState().path;
  if (!path) {
    const dir = data.videoPath.replace(/[\\/][^\\/]*$/, "");
    const chosen = await save({ defaultPath: `${dir}\\${projectFileName(data.videoPath)}`, filters: [{ name: filterName, extensions: [PROJECT_EXT] }] });
    if (!chosen) return null;
    path = chosen;
  }
  await invoke("write_text_file", { path, contents: buildProject(data) });
  useProject.setState({ path, dirty: false });
  rememberRecent(path);
  return path;
}

export type OpenResult = { ok: true } | { ok: false; error: ProjectError | "read_failed" | "video_missing" } | null;

/** Abre un proyecto (diálogo si no se da ruta). */
export async function openProject(filterName: string, given?: string): Promise<OpenResult> {
  const path = given ?? (await open({ multiple: false, filters: [{ name: filterName, extensions: [PROJECT_EXT] }] }));
  if (typeof path !== "string") return null;
  let text: string;
  try {
    text = await invoke<string>("read_text_file", { path });
  } catch {
    return { ok: false, error: "read_failed" };
  }
  const r = parseProject(text);
  if (!r.ok) return r;
  const res = await applyProject(r.project, path);
  if (res.ok) rememberRecent(path);
  return res;
}

/** Restaura un proyecto en la app. Si el video se movió, pide buscarlo. */
export async function applyProject(data: ProjectData, path: string | null): Promise<{ ok: true } | { ok: false; error: "video_missing" }> {
  let videoPath = data.videoPath;
  if (!(await invoke<boolean>("path_exists", { path: videoPath }).catch(() => false))) {
    const found = await open({ multiple: false, title: videoPath.replace(/^.*[\\/]/, ""), filters: [{ name: "Video", extensions: VIDEO_EXT }] });
    if (typeof found !== "string") return { ok: false, error: "video_missing" };
    videoPath = found;
  }
  const info = await invoke<VideoInfo>("probe_video", { path: videoPath });
  applying = true;
  try {
    const app = useApp.getState();
    app.ensureTemplates(data.templates);
    app.loadVideo(videoPath, convertFileSrc(videoPath), info);
    // Recortes de cada plantilla del proyecto
    const memTemplates = { ...useApp.getState().memory.templates };
    for (const [id, crops] of Object.entries(data.crops)) memTemplates[id] = { crops };
    useApp.getState().set({ memory: { ...useApp.getState().memory, templates: memTemplates } });
    useApp.getState().setTemplate(data.templateId);
    const outPoint = Math.min(data.outPoint, info.duration);
    useApp.getState().set({
      inPoint: Math.min(data.inPoint, Math.max(0, outPoint - 0.5)),
      outPoint,
      clipTitle: data.clipTitle,
      cuts: data.cuts,
      baseTemplateId: data.baseTemplateId,
      baseZoom: data.baseZoom,
      baseRemoved: data.baseRemoved,
      baseRemovedAuto: data.baseRemovedAuto,
      transcript: data.transcript ? { ...data.transcript, path: videoPath } : null,
      showCaptions: data.showCaptions,
    });
    const v = useApp.getState().videoEl;
    if (v) v.currentTime = data.inPoint;
    useProject.setState({ path, dirty: false, restoreOffer: null });
  } finally {
    // Dejar pasar los cambios que provoca la propia restauración
    setTimeout(() => (applying = false), 50);
  }
  return { ok: true };
}

let autosaveTimer: ReturnType<typeof setTimeout> | undefined;
let initialized = false;

/** Recientes, autoguardado y marca de "cambios sin guardar". Llamar una vez tras cargar memory.json. */
export async function initProjects() {
  if (initialized) return;
  initialized = true;
  useProject.setState({ recent: useApp.getState().memory.recentProjects ?? [] });

  // ¿Hay una sesión anterior que recuperar?
  const raw = await invoke<{ project?: string; path?: string | null } | null>("load_autosave").catch(() => null);
  if (raw?.project) {
    const r = parseProject(raw.project);
    if (r.ok && !useApp.getState().videoPath) useProject.setState({ restoreOffer: { data: r.project, path: raw.path ?? null } });
  }

  const WATCH = ["videoPath", "inPoint", "outPoint", "templateId", "crops", "clipTitle", "cuts", "baseTemplateId", "baseZoom", "baseRemoved", "transcript", "showCaptions", "templates"] as const;
  useApp.subscribe((s, prev) => {
    if (applying || !s.videoPath) return;
    if (!WATCH.some((k) => s[k] !== prev[k])) return;
    if (s.videoPath === prev.videoPath && !useProject.getState().dirty) useProject.setState({ dirty: true });
    // Autoguardado de la sesión (con retardo)
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => {
      const data = snapshotProject();
      if (data) invoke("save_autosave", { value: { project: buildProject(data), path: useProject.getState().path } }).catch(() => {});
    }, 1500);
  });
}

export function discardRestore() {
  useProject.setState({ restoreOffer: null });
  invoke("clear_autosave").catch(() => {});
}
