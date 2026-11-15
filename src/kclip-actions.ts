/** Exportar / importar plantillas `.kclip` (diálogos + archivos + biblioteca). */
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { assetToBase64, saveBase64Asset } from "./core/images";
import { buildKclip, kclipFileName, parseKclip, type KclipError } from "./core/template/kclip";
import type { Template } from "./core/template/types";
import { useApp } from "./store";

/** Pide dónde guardar y escribe el .kclip con las imágenes incrustadas. Devuelve la ruta o null. */
export async function exportKclip(template: Template, displayName: string, fileFilterName: string): Promise<string | null> {
  const path = await save({ defaultPath: kclipFileName(displayName), filters: [{ name: fileFilterName, extensions: ["kclip"] }] });
  if (!path) return null;
  const assets: Record<string, string> = {};
  for (const img of template.images) if (!(img.asset in assets)) assets[img.asset] = await assetToBase64(img.asset);
  await invoke("write_text_file", { path, contents: buildKclip({ ...template, name: displayName }, assets) });
  return path;
}

export type ImportResult = { ok: true; name: string } | { ok: false; error: KclipError | "read_failed" } | null;

/** Pide un .kclip, guarda sus imágenes y lo añade como plantilla propia (y la activa). */
export async function importKclip(fileFilterName: string): Promise<ImportResult> {
  const path = await open({ multiple: false, filters: [{ name: fileFilterName, extensions: ["kclip"] }] });
  if (typeof path !== "string") return null;
  let text: string;
  try {
    text = await invoke<string>("read_text_file", { path });
  } catch {
    return { ok: false, error: "read_failed" };
  }
  const r = parseKclip(text);
  if (!r.ok) return r;
  for (const [asset, b64] of Object.entries(r.assets)) await saveBase64Asset(asset, b64);
  useApp.getState().addCustomTemplate(r.template);
  return { ok: true, name: r.template.name };
}
