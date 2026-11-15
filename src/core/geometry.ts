/**
 * Geometría compartida entre la vista previa (canvas) y el render (FFmpeg).
 * Toda conversión normalizado → píxeles pasa por aquí para que ambos coincidan al píxel.
 */
import type { NormRect, Slot, Template } from "./template/types";

export interface PxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Rectángulo normalizado → píxeles del canvas de salida (dimensiones pares para yuv420p). */
export function rectPx(t: Template, rect: NormRect): PxRect {
  const W = t.canvas.w;
  const H = t.canvas.h;
  const x = Math.round(rect.x * W);
  const y = Math.round(rect.y * H);
  const w = Math.min(even(rect.w * W), W - x - ((W - x) % 2));
  const h = Math.min(even(rect.h * H), H - y - ((H - y) % 2));
  return { x, y, w, h };
}

/** Rectángulo de un slot en píxeles del canvas de salida. */
export const slotPx = (t: Template, slot: Slot): PxRect => rectPx(t, slot.rect);

/** Recorte de origen en píxeles del video (pares y dentro de los límites). */
export function sourcePx(crop: NormRect, vw: number, vh: number): PxRect {
  const x = Math.min(Math.max(0, Math.round((crop.x * vw) / 2) * 2), vw - 2);
  const y = Math.min(Math.max(0, Math.round((crop.y * vh) / 2) * 2), vh - 2);
  const w = Math.min(even(crop.w * vw), Math.floor((vw - x) / 2) * 2);
  const h = Math.min(even(crop.h * vh), Math.floor((vh - y) / 2) * 2);
  return { x, y, w, h };
}

/** Radio efectivo: nunca mayor que medio lado (así radius alto = círculo/píldora). */
export function effectiveRadius(r: number, w: number, h: number): number {
  return Math.max(0, Math.min(r, Math.floor(Math.min(w, h) / 2)));
}

/**
 * Sub-rectángulo del recorte de origen que se ve en modo "cover"
 * (equivalente a FFmpeg: scale=increase + crop centrado).
 */
export function coverSource(src: PxRect, dstW: number, dstH: number): PxRect {
  const scale = Math.max(dstW / src.w, dstH / src.h);
  const w = dstW / scale;
  const h = dstH / scale;
  return { x: src.x + (src.w - w) / 2, y: src.y + (src.h - h) / 2, w, h };
}

/** Rectángulo destino en modo "contain" dentro del slot (letterbox centrado). */
export function containDest(src: PxRect, dst: PxRect): PxRect {
  const scale = Math.min(dst.w / src.w, dst.h / src.h);
  const w = src.w * scale;
  const h = src.h * scale;
  return { x: dst.x + (dst.w - w) / 2, y: dst.y + (dst.h - h) / 2, w, h };
}

/** Factor de reducción usado para el fondo desenfocado (rápido en FFmpeg y en canvas). */
export const BLUR_DOWNSCALE = 8;

export function blurRadiusSmall(strength: number): number {
  return Math.max(1, Math.round(strength / BLUR_DOWNSCALE));
}

/** Proporción en píxeles (w/h) del primer slot que usa ese rol; undefined si no se usa. */
export function roleAspect(t: Template, role: Slot["role"]): number | undefined {
  const slot = t.slots.find((s) => s.role === role);
  if (!slot) return undefined;
  const px = slotPx(t, slot);
  return px.w / px.h;
}

/** Cuánto se amplía el recorte para llenar su slot (>1 = se ve pixelado). */
export function upscaleFactor(t: Template, role: Slot["role"], crop: NormRect, vw: number, vh: number): number {
  let worst = 0;
  for (const slot of t.slots.filter((s) => s.role === role)) {
    const px = slotPx(t, slot);
    const src = sourcePx(crop, vw, vh);
    const f = slot.fit === "cover" ? Math.max(px.w / src.w, px.h / src.h) : Math.min(px.w / src.w, px.h / src.h);
    worst = Math.max(worst, f);
  }
  return worst;
}

/** Margen alrededor del slot que ocupa su sombra (blur + desplazamiento hacia abajo). */
export function shadowPad(blur: number): number {
  return Math.ceil(blur * 1.6 + blur * 0.25) + 2;
}
export const shadowOffsetY = (blur: number) => blur * 0.25;
