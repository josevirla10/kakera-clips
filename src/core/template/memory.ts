/**
 * Memoria por plantilla: cada plantilla recuerda sus recortes de origen (cámara / gameplay).
 * Se guarda en memory.json; aquí solo hay funciones puras.
 */
import { z } from "zod";
import { fitAspect } from "../crop";
import { roleAspect } from "../geometry";
import { DEFAULT_CROPS } from "./presets";
import { NormRect, SourceRole, type SourceCrops, type Template } from "./types";

const Crops = z.object({ camera: NormRect, gameplay: NormRect });

export const MemoryFile = z.object({
  lastTemplateId: z.string().optional(),
  /** Proyectos abiertos recientemente (rutas .kproj). */
  recentProjects: z.array(z.string()).optional(),
  templates: z.record(z.string(), z.object({ crops: Crops })).default({}),
});
export type MemoryFile = z.infer<typeof MemoryFile>;

export const EMPTY_MEMORY: MemoryFile = { templates: {} };

/** Lee memory.json tolerando archivos viejos o dañados: descarta solo lo inválido. */
export function parseMemory(raw: unknown): MemoryFile {
  if (!raw || typeof raw !== "object") return { templates: {} };
  const r = raw as { lastTemplateId?: unknown; templates?: unknown };
  const templates: MemoryFile["templates"] = {};
  if (r.templates && typeof r.templates === "object") {
    for (const [id, entry] of Object.entries(r.templates as Record<string, unknown>)) {
      const ok = z.object({ crops: Crops }).safeParse(entry);
      if (ok.success) templates[id] = ok.data;
    }
  }
  const recent = (raw as { recentProjects?: unknown }).recentProjects;
  return {
    lastTemplateId: typeof r.lastTemplateId === "string" ? r.lastTemplateId : undefined,
    recentProjects: Array.isArray(recent) ? recent.filter((x): x is string => typeof x === "string").slice(0, 8) : undefined,
    templates,
  };
}

/**
 * Recortes iniciales para una plantilla sin memoria: parte de `from` (lo que el usuario
 * ya marcó, así la cámara no "salta") y adapta la proporción de los roles bloqueados.
 */
export function seedCrops(
  from: SourceCrops,
  t: Template,
  locks: Record<SourceRole, boolean>,
  video?: { width: number; height: number },
): SourceCrops {
  const out = { ...from };
  if (!video) return out;
  for (const role of SourceRole.options) {
    const aspect = roleAspect(t, role);
    if (aspect && locks[role]) out[role] = fitAspect(from[role], { vw: video.width, vh: video.height, aspect });
  }
  return out;
}

const same = (a: NormRect, b: NormRect) =>
  Math.abs(a.x - b.x) < 1e-4 && Math.abs(a.y - b.y) < 1e-4 && Math.abs(a.w - b.w) < 1e-4 && Math.abs(a.h - b.h) < 1e-4;

/** ¿La plantilla tiene recortes guardados distintos de los de fábrica? */
export function isCustomized(mem: MemoryFile, id: string): boolean {
  const m = mem.templates[id];
  return !!m && (!same(m.crops.camera, DEFAULT_CROPS.camera) || !same(m.crops.gameplay, DEFAULT_CROPS.gameplay));
}
