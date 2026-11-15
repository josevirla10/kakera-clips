/**
 * Imágenes del usuario (logos / marcas de agua): importar, cargar y dibujar.
 * Se cargan desde bytes (Blob del mismo origen), así el canvas no queda "contaminado"
 * y se puede exportar a PNG para FFmpeg.
 */
import { invoke } from "@tauri-apps/api/core";
import type { ImageLayer } from "./template/types";

const MAX_SIDE = 1024;
const cache = new Map<string, HTMLImageElement>();
const pending = new Map<string, Promise<HTMLImageElement | null>>();
/** Se llama cuando termina de cargar una imagen (para redibujar la vista previa). */
let onLoaded: () => void = () => {};
export const setImageLoadedCallback = (fn: () => void) => (onLoaded = fn);

function fromBytes(bytes: ArrayBuffer | Uint8Array): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "image/png" }));
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("bad_image"));
    img.src = url;
  });
}

/** Imagen ya cargada o null (y la pide en segundo plano). Para dibujar en cada fotograma. */
export function getImage(asset: string): HTMLImageElement | null {
  const img = cache.get(asset);
  if (img) return img;
  void ensureImage(asset);
  return null;
}

/** Espera a que la imagen esté cargada (para generar el PNG de exportación). */
export function ensureImage(asset: string): Promise<HTMLImageElement | null> {
  const hit = cache.get(asset);
  if (hit) return Promise.resolve(hit);
  let p = pending.get(asset);
  if (!p) {
    p = invoke<ArrayBuffer>("read_asset", { name: asset })
      .then(fromBytes)
      .then((img) => {
        cache.set(asset, img);
        onLoaded();
        return img;
      })
      .catch(() => null)
      .finally(() => pending.delete(asset));
    pending.set(asset, p);
  }
  return p;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
}

/** Convierte cualquier imagen a PNG (máx. 1024 px de lado) y la guarda; devuelve su nombre. */
export async function importImageBytes(bytes: ArrayBuffer | Uint8Array): Promise<{ asset: string; w: number; h: number }> {
  const img = await fromBytes(bytes);
  const s = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * s));
  const h = Math.max(1, Math.round(img.naturalHeight * s));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, w, h);
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("bad_image"))), "image/png"));
  const png = new Uint8Array(await blob.arrayBuffer());
  const asset = `${await sha256Hex(png)}.png`;
  await invoke("save_asset", { name: asset, bytes: Array.from(png) });
  cache.set(asset, await fromBytes(png));
  return { asset, w, h };
}

export async function importImageFile(path: string) {
  const bytes = await invoke<ArrayBuffer>("read_user_file", { path });
  return importImageBytes(bytes);
}

/** PNG guardado → base64 (para incrustar en .kclip). */
export async function assetToBase64(asset: string): Promise<string> {
  const buf = new Uint8Array(await invoke<ArrayBuffer>("read_asset", { name: asset }));
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** base64 de un .kclip → guardado en la carpeta de imágenes con su mismo nombre. */
export async function saveBase64Asset(asset: string, b64: string) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  await invoke("save_asset", { name: asset, bytes: Array.from(bytes) });
}

/** Dibuja una capa de imagen en `box` (px del canvas). Si aún no cargó, no dibuja nada. */
export function drawImageLayer(ctx: CanvasRenderingContext2D, layer: ImageLayer, box: { x: number; y: number; w: number; h: number }, img: HTMLImageElement | null) {
  if (!img || layer.opacity <= 0) return;
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.imageSmoothingQuality = "high";
  if (layer.radius > 0) {
    ctx.beginPath();
    ctx.roundRect(box.x, box.y, box.w, box.h, Math.min(layer.radius, box.w / 2, box.h / 2));
    ctx.clip();
  }
  if (layer.fit === "cover") {
    const s = Math.max(box.w / iw, box.h / ih);
    const sw = box.w / s;
    const sh = box.h / s;
    ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, box.x, box.y, box.w, box.h);
  } else {
    const s = Math.min(box.w / iw, box.h / ih);
    const w = iw * s;
    const h = ih * s;
    ctx.drawImage(img, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h);
  }
  ctx.restore();
}
