/**
 * Proyectos `.kproj`: todo lo necesario para reabrir un clip a medias.
 * Formato versionado y tolerante: si una versión futura añade campos, los proyectos antiguos
 * siguen abriéndose (lo que falta toma su valor por defecto). Solo funciones puras.
 */
import { z } from "zod";
import { NormRect, Template } from "./template/types";

export const PROJECT_FORMAT = "kakera-clips-project";
export const PROJECT_VERSION = 1;

const Zoom = z.object({ role: z.enum(["camera", "gameplay"]), factor: z.number().min(1).max(4) });
const Cut = z.object({
  id: z.string(),
  time: z.number(),
  templateId: z.string(),
  zoom: Zoom.optional(),
  removed: z.boolean().optional(),
  auto: z.boolean().optional(),
});
const Word = z.object({ text: z.string(), start: z.number(), end: z.number() });
const Crops = z.object({ camera: NormRect, gameplay: NormRect });

export const ProjectFile = z.object({
  format: z.literal(PROJECT_FORMAT),
  version: z.number().int().min(1),
  /** Ruta del video original. */
  videoPath: z.string(),
  inPoint: z.number().min(0),
  outPoint: z.number().min(0),
  templateId: z.string(),
  /** Copia de las plantillas usadas (activa y de cada tramo), por si cambian o se borran después. */
  templates: z.array(Template).default([]),
  /** Recortes por plantilla usada. */
  crops: z.record(z.string(), Crops).default({}),
  clipTitle: z.string().default(""),
  cuts: z.array(Cut).default([]),
  baseTemplateId: z.string().nullable().default(null),
  baseZoom: Zoom.optional(),
  baseRemoved: z.boolean().default(false),
  baseRemovedAuto: z.boolean().default(false),
  transcript: z.object({ language: z.string(), words: z.array(Word) }).nullable().default(null),
  showCaptions: z.boolean().default(true),
});
export type ProjectFile = z.infer<typeof ProjectFile>;

export type ProjectData = Omit<ProjectFile, "format" | "version">;

export function buildProject(data: ProjectData): string {
  return JSON.stringify({ format: PROJECT_FORMAT, version: PROJECT_VERSION, ...data }, null, 2);
}

export type ProjectError = "not_json" | "not_project" | "newer_version" | "invalid";

/** Lee un proyecto; nunca lanza: devuelve el error como código traducible. */
export function parseProject(text: string): { ok: true; project: ProjectFile } | { ok: false; error: ProjectError } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "not_json" };
  }
  const r = raw as { format?: unknown; version?: unknown };
  if (r?.format !== PROJECT_FORMAT) return { ok: false, error: "not_project" };
  if (typeof r.version === "number" && r.version > PROJECT_VERSION) return { ok: false, error: "newer_version" };
  const parsed = ProjectFile.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const p = parsed.data;
  // Coherencia mínima del tramo
  if (p.outPoint <= p.inPoint) return { ok: false, error: "invalid" };
  return { ok: true, project: p };
}

/** Ids de plantillas que usa el proyecto (la activa, la del tramo inicial y las de cada corte). */
export function usedTemplateIds(p: Pick<ProjectData, "templateId" | "baseTemplateId" | "cuts">): string[] {
  return [...new Set([p.templateId, ...(p.baseTemplateId ? [p.baseTemplateId] : []), ...p.cuts.map((c) => c.templateId)])];
}

export const projectFileName = (videoPath: string) => `${videoPath.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "") || "proyecto"}.kproj`;

/** Lista de recientes: el abierto primero, sin repetidos, máximo `max`. */
export function pushRecent(list: string[], path: string, max = 8): string[] {
  return [path, ...list.filter((p) => p.toLowerCase() !== path.toLowerCase())].slice(0, max);
}
