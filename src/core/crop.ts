/**
 * Operaciones puras sobre recortes de origen (coordenadas normalizadas 0–1 del video).
 * Sin DOM: el editor solo traduce el ratón a estas llamadas.
 */
import type { NormRect } from "./template/types";

export type Handle = "move" | "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se";

export interface CropCtx {
  vw: number;
  vh: number;
  /** Proporción en píxeles (ancho/alto) a respetar; undefined = libre. */
  aspect?: number;
}

export interface Guides {
  x: number[];
  y: number[];
}

export const MIN_SIZE = 0.03;
const SNAP = 0.012;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Proporción en espacio normalizado (w/h) equivalente a `aspect` en píxeles. */
export const normAspect = (ctx: CropCtx) => (ctx.aspect! * ctx.vh) / ctx.vw;

export function clampRect(r: NormRect): NormRect {
  const w = clamp(r.w, MIN_SIZE, 1);
  const h = clamp(r.h, MIN_SIZE, 1);
  return { x: clamp(r.x, 0, 1 - w), y: clamp(r.y, 0, 1 - h), w, h };
}

/** Escala (w,h) manteniendo proporción para que quepa en (maxW,maxH) y no baje del mínimo. */
function boundSize(w: number, h: number, maxW: number, maxH: number) {
  // Si el arrastre invirtió el tamaño, partimos de algo diminuto con la misma proporción.
  const ratio = w / h;
  if (!(w > 0) || !(h > 0)) {
    w = Math.abs(ratio) * 1e-3 || 1e-3;
    h = w / (Math.abs(ratio) || 1);
  }
  let s = Math.max(1, MIN_SIZE / w, MIN_SIZE / h);
  w *= s;
  h *= s;
  s = Math.min(1, maxW / w, maxH / h); // el máximo manda sobre el mínimo
  return { w: w * s, h: h * s };
}

/** Mueve con imán a bordes y centro del video. Devuelve las guías activas. */
export function moveRect(start: NormRect, dx: number, dy: number, snap = true): { rect: NormRect; guides: Guides } {
  let x = clamp(start.x + dx, 0, 1 - start.w);
  let y = clamp(start.y + dy, 0, 1 - start.h);
  const guides: Guides = { x: [], y: [] };
  if (snap) {
    const sx = snapAxis(x, start.w);
    const sy = snapAxis(y, start.h);
    x = sx.pos;
    y = sy.pos;
    if (sx.guide !== undefined) guides.x.push(sx.guide);
    if (sy.guide !== undefined) guides.y.push(sy.guide);
  }
  return { rect: { ...start, x, y }, guides };
}

function snapAxis(pos: number, size: number): { pos: number; guide?: number } {
  const center = pos + size / 2;
  if (Math.abs(center - 0.5) < SNAP) return { pos: 0.5 - size / 2, guide: 0.5 };
  if (Math.abs(pos) < SNAP) return { pos: 0, guide: 0 };
  if (Math.abs(pos + size - 1) < SNAP) return { pos: 1 - size, guide: 1 };
  return { pos };
}

/** Redimensiona desde un tirador. Con `ctx.aspect` mantiene la proporción. */
export function resizeRect(start: NormRect, handle: Handle, dx: number, dy: number, ctx: CropCtx): NormRect {
  if (handle === "move") return moveRect(start, dx, dy, false).rect;
  const { x, y, w, h } = start;
  const hasE = handle.includes("e");
  const hasW = handle.includes("w");
  const hasN = handle.includes("n");
  const hasS = handle.includes("s");

  if (!ctx.aspect) {
    let nx = x, ny = y, nw = w, nh = h;
    if (hasW) { nx = clamp(x + dx, 0, x + w - MIN_SIZE); nw = w + x - nx; }
    if (hasE) nw = clamp(w + dx, MIN_SIZE, 1 - x);
    if (hasN) { ny = clamp(y + dy, 0, y + h - MIN_SIZE); nh = h + y - ny; }
    if (hasS) nh = clamp(h + dy, MIN_SIZE, 1 - y);
    return { x: nx, y: ny, w: nw, h: nh };
  }

  const a = normAspect(ctx);
  const cx = x + w / 2;
  const cy = y + h / 2;

  if (handle.length === 2) {
    // Esquina: ancla en la esquina opuesta
    const ax = hasE ? x : x + w;
    const ay = hasS ? y : y + h;
    const cw = w + (hasE ? dx : -dx);
    const ch = h + (hasS ? dy : -dy);
    let nw = Math.abs(cw - w) / w >= Math.abs(ch - h) / h ? cw : ch * a;
    let nh = nw / a;
    ({ w: nw, h: nh } = boundSize(nw, nh, hasE ? 1 - ax : ax, hasS ? 1 - ay : ay));
    return { x: hasE ? ax : ax - nw, y: hasS ? ay : ay - nh, w: nw, h: nh };
  }

  if (hasE || hasW) {
    // Lado vertical: el ancho manda, el alto crece centrado
    const ax = hasE ? x : x + w;
    let nw = w + (hasE ? dx : -dx);
    let nh = nw / a;
    ({ w: nw, h: nh } = boundSize(nw, nh, hasE ? 1 - ax : ax, 2 * Math.min(cy, 1 - cy)));
    return { x: hasE ? ax : ax - nw, y: cy - nh / 2, w: nw, h: nh };
  }

  // Lado horizontal: el alto manda, el ancho crece centrado
  const ay = hasS ? y : y + h;
  let nh = h + (hasS ? dy : -dy);
  let nw = nh * a;
  ({ w: nw, h: nh } = boundSize(nw, nh, 2 * Math.min(cx, 1 - cx), hasS ? 1 - ay : ay));
  return { x: cx - nw / 2, y: hasS ? ay : ay - nh, w: nw, h: nh };
}

/** Zoom con la rueda: escala alrededor del punto (px,py) manteniendo proporción. */
export function zoomRect(start: NormRect, factor: number, px: number, py: number): NormRect {
  const f = clamp(factor, Math.max(MIN_SIZE / start.w, MIN_SIZE / start.h), Math.min(1 / start.w, 1 / start.h));
  const w = start.w * f;
  const h = start.h * f;
  return clampRect({ x: px - (px - start.x) * f, y: py - (py - start.y) * f, w, h });
}

/** Ajusta a la proporción manteniendo centro y área aproximada. */
export function fitAspect(r: NormRect, ctx: CropCtx): NormRect {
  if (!ctx.aspect) return r;
  const a = normAspect(ctx);
  let w = Math.sqrt(r.w * r.h * a);
  let h = w / a;
  ({ w, h } = boundSize(w, h, 1, 1));
  return clampRect({ x: r.x + r.w / 2 - w / 2, y: r.y + r.h / 2 - h / 2, w, h });
}

/** Dibuja un recorte nuevo arrastrando desde p0 hasta p1. */
export function drawRect(x0: number, y0: number, x1: number, y1: number, ctx: CropCtx): NormRect {
  x1 = clamp(x1, 0, 1);
  y1 = clamp(y1, 0, 1);
  let w = Math.abs(x1 - x0);
  let h = Math.abs(y1 - y0);
  if (ctx.aspect) {
    const a = normAspect(ctx);
    if (w / a > h) h = w / a;
    else w = h * a;
    ({ w, h } = boundSize(w, h, x1 >= x0 ? 1 - x0 : x0, y1 >= y0 ? 1 - y0 : y0));
  }
  w = Math.max(w, MIN_SIZE);
  h = Math.max(h, MIN_SIZE);
  return clampRect({ x: x1 >= x0 ? x0 : x0 - w, y: y1 >= y0 ? y0 : y0 - h, w, h });
}
