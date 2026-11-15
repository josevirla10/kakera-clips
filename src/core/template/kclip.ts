/**
 * Formato `.kclip`: una plantilla compartible con sus imágenes incrustadas (base64),
 * para que funcione igual en otro PC. Solo funciones puras.
 */
import { z } from "zod";
import { Template } from "./types";

export const KCLIP_FORMAT = "kakera-clips-template";
export const KCLIP_VERSION = 1;

const KclipFile = z.object({
  format: z.literal(KCLIP_FORMAT),
  version: z.number().int().min(1),
  template: Template,
  /** nombre de asset → PNG en base64 */
  assets: z.record(z.string().regex(/^[a-f0-9]+\.png$/), z.string()).default({}),
});

export function buildKclip(template: Template, assets: Record<string, string>): string {
  const used = new Set(template.images.map((i) => i.asset));
  const embedded = Object.fromEntries(Object.entries(assets).filter(([k]) => used.has(k)));
  const missing = [...used].filter((a) => !(a in embedded));
  if (missing.length) throw new Error(`missing_assets:${missing.join(",")}`);
  return JSON.stringify({ format: KCLIP_FORMAT, version: KCLIP_VERSION, template, assets: embedded }, null, 2);
}

export type KclipError = "not_json" | "not_kclip" | "newer_version" | "invalid";

/** Lee un `.kclip`; nunca lanza: devuelve el error como código traducible. */
export function parseKclip(text: string): { ok: true; template: Template; assets: Record<string, string> } | { ok: false; error: KclipError } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "not_json" };
  }
  const r = raw as { format?: unknown; version?: unknown };
  if (r?.format !== KCLIP_FORMAT) return { ok: false, error: "not_kclip" };
  if (typeof r.version === "number" && r.version > KCLIP_VERSION) return { ok: false, error: "newer_version" };
  const parsed = KclipFile.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "invalid" };
  // Las imágenes deben venir incluidas
  if (parsed.data.template.images.some((i) => !(i.asset in parsed.data.assets))) return { ok: false, error: "invalid" };
  return { ok: true, template: parsed.data.template, assets: parsed.data.assets };
}

/** Nombre de archivo seguro para guardar el `.kclip`. */
export const kclipFileName = (name: string) => `${(name.trim() || "plantilla").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")}.kclip`;
