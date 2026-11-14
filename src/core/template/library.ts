/**
 * Biblioteca de plantillas: las de fábrica (presets) con los cambios del usuario encima,
 * más las plantillas propias. Se guarda en templates.json; aquí solo hay funciones puras.
 */
import { PRESETS } from "./presets";
import { Template } from "./types";

export interface LibraryFile {
  /** Diseños de fábrica modificados por el usuario (por id). ↺ los borra. */
  overrides: Record<string, Template>;
  /** Plantillas creadas por el usuario. */
  custom: Template[];
}

export const EMPTY_LIBRARY: LibraryFile = { overrides: {}, custom: [] };
const PRESET_IDS = new Set(PRESETS.map((p) => p.id));

export const isPreset = (id: string) => PRESET_IDS.has(id);

/** Lee templates.json descartando solo las plantillas inválidas. */
export function parseLibrary(raw: unknown): LibraryFile {
  const out: LibraryFile = { overrides: {}, custom: [] };
  if (!raw || typeof raw !== "object") return out;
  const r = raw as { overrides?: unknown; custom?: unknown };
  if (r.overrides && typeof r.overrides === "object")
    for (const [id, t] of Object.entries(r.overrides as Record<string, unknown>)) {
      const ok = Template.safeParse(t);
      if (ok.success && isPreset(id)) out.overrides[id] = { ...ok.data, id };
    }
  if (Array.isArray(r.custom)) {
    const seen = new Set<string>();
    for (const t of r.custom) {
      const ok = Template.safeParse(t);
      if (ok.success && !isPreset(ok.data.id) && !seen.has(ok.data.id)) {
        seen.add(ok.data.id);
        out.custom.push(ok.data);
      }
    }
  }
  return out;
}

/** Lista visible: presets (con sus cambios) y luego las propias. */
export function buildTemplates(lib: LibraryFile): Template[] {
  return [...PRESETS.map((p) => lib.overrides[p.id] ?? p), ...lib.custom];
}

/** Guarda una versión editada: como override si es de fábrica, o reemplazando la propia. */
export function putTemplate(lib: LibraryFile, t: Template): LibraryFile {
  if (isPreset(t.id)) return { ...lib, overrides: { ...lib.overrides, [t.id]: t } };
  return { ...lib, custom: lib.custom.map((c) => (c.id === t.id ? t : c)) };
}

export function newTemplateId(existing: string[], now = Date.now()): string {
  let id = `custom-${now.toString(36)}`;
  let i = 2;
  while (existing.includes(id)) id = `custom-${now.toString(36)}-${i++}`;
  return id;
}

/** Copia una plantilla como propia (justo después de la original en la lista de propias). */
export function duplicateTemplate(lib: LibraryFile, source: Template, name: string, now?: number): { lib: LibraryFile; id: string } {
  const all = buildTemplates(lib).map((t) => t.id);
  const id = newTemplateId(all, now);
  const copy: Template = { ...structuredClone(source), id, name, description: source.description };
  const idx = lib.custom.findIndex((c) => c.id === source.id);
  const custom = [...lib.custom];
  custom.splice(idx >= 0 ? idx + 1 : custom.length, 0, copy);
  return { lib: { ...lib, custom }, id };
}

export function removeTemplate(lib: LibraryFile, id: string): LibraryFile {
  if (isPreset(id)) {
    const overrides = { ...lib.overrides };
    delete overrides[id];
    return { ...lib, overrides };
  }
  return { ...lib, custom: lib.custom.filter((c) => c.id !== id) };
}
