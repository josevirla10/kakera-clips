/**
 * Edición del diseño de una plantilla: mover y redimensionar slots sobre el canvas 9:16
 * con imán a bordes, centro y a los demás slots. Coordenadas normalizadas (0–1) del canvas.
 */
import { clampRect, resizeRect, type Handle } from "./crop";
import type { ImageLayer, NormRect, Slot, SocialLayer, Template, TextLayer } from "./template/types";

export interface Targets {
  x: number[];
  y: number[];
}
export interface Guides {
  x: number[];
  y: number[];
}

/** Líneas a las que se imanta una capa: bordes y centro del canvas, y bordes/centros de las otras capas (espacios y textos). */
export function snapTargets(t: Template, excludeId?: string): Targets {
  const x = [0, 0.5, 1];
  const y = [0, 0.5, 1];
  for (const s of [...t.slots, ...t.images, ...t.socials, ...t.texts]) {
    if (s.id === excludeId) continue;
    x.push(s.rect.x, s.rect.x + s.rect.w / 2, s.rect.x + s.rect.w);
    y.push(s.rect.y, s.rect.y + s.rect.h / 2, s.rect.y + s.rect.h);
  }
  return { x, y };
}

/** Busca el desplazamiento más pequeño que alinea alguno de `points` con algún objetivo. */
function bestSnap(points: number[], targets: number[], tol: number): { delta: number; guide?: number } {
  let best = { delta: 0, guide: undefined as number | undefined, dist: tol };
  for (const p of points)
    for (const t of targets) {
      const d = Math.abs(t - p);
      if (d <= best.dist) best = { delta: t - p, guide: t, dist: d };
    }
  return { delta: best.delta, guide: best.guide };
}

export function moveSlot(start: NormRect, dx: number, dy: number, targets: Targets | null, tol: number): { rect: NormRect; guides: Guides } {
  let r = clampRect({ ...start, x: start.x + dx, y: start.y + dy });
  const guides: Guides = { x: [], y: [] };
  if (targets) {
    const sx = bestSnap([r.x, r.x + r.w / 2, r.x + r.w], targets.x, tol);
    const sy = bestSnap([r.y, r.y + r.h / 2, r.y + r.h], targets.y, tol);
    r = clampRect({ ...r, x: r.x + sx.delta, y: r.y + sy.delta });
    if (sx.guide !== undefined) guides.x.push(sx.guide);
    if (sy.guide !== undefined) guides.y.push(sy.guide);
  }
  return { rect: r, guides };
}

/**
 * Redimensiona un slot. `keepAspect` conserva la proporción actual (en píxeles del canvas).
 * Sin proporción fija, los bordes que se mueven se imantan a los objetivos.
 */
export function resizeSlot(
  start: NormRect,
  handle: Handle,
  dx: number,
  dy: number,
  canvas: { w: number; h: number },
  keepAspect: boolean,
  targets: Targets | null,
  tol: number,
): { rect: NormRect; guides: Guides } {
  const aspect = keepAspect ? (start.w * canvas.w) / (start.h * canvas.h) : undefined;
  let r = resizeRect(start, handle, dx, dy, { vw: canvas.w, vh: canvas.h, aspect });
  const guides: Guides = { x: [], y: [] };
  if (targets && !keepAspect) {
    if (handle.includes("e")) {
      const s = bestSnap([r.x + r.w], targets.x, tol);
      r = { ...r, w: r.w + s.delta };
      if (s.guide !== undefined) guides.x.push(s.guide);
    }
    if (handle.includes("w")) {
      const s = bestSnap([r.x], targets.x, tol);
      r = { ...r, x: r.x + s.delta, w: r.w - s.delta };
      if (s.guide !== undefined) guides.x.push(s.guide);
    }
    if (handle.includes("s")) {
      const s = bestSnap([r.y + r.h], targets.y, tol);
      r = { ...r, h: r.h + s.delta };
      if (s.guide !== undefined) guides.y.push(s.guide);
    }
    if (handle.includes("n")) {
      const s = bestSnap([r.y], targets.y, tol);
      r = { ...r, y: r.y + s.delta, h: r.h - s.delta };
      if (s.guide !== undefined) guides.y.push(s.guide);
    }
    r = clampRect(r);
  }
  return { rect: r, guides };
}

/** Id libre para una capa nueva (espacio o texto) dentro de la plantilla. */
export function nextSlotId(t: Template, base: string): string {
  const ids = new Set([...t.slots, ...t.images, ...t.socials, ...t.texts].map((s) => s.id));
  if (!ids.has(base)) return base;
  let i = 2;
  while (ids.has(`${base}-${i}`)) i++;
  return `${base}-${i}`;
}

/** Slot nuevo centrado, con una forma razonable para su rol. */
export function newSlot(t: Template, role: Slot["role"]): Slot {
  const w = role === "camera" ? 0.4 : 1;
  const hPx = role === "camera" ? w * t.canvas.w : (w * t.canvas.w * 9) / 16;
  const h = Math.min(1, hPx / t.canvas.h);
  return {
    id: nextSlotId(t, role === "camera" ? "cam" : "game"),
    role,
    rect: { x: (1 - w) / 2, y: (1 - h) / 2, w, h },
    fit: "cover",
    style: { radius: role === "camera" ? 24 : 0 },
  };
}

/** Mueve un slot en el orden de dibujo (+1 = hacia delante). */
export function reorderSlot(t: Template, id: string, dir: 1 | -1 | "front" | "back"): Template {
  const slots = [...t.slots];
  const i = slots.findIndex((s) => s.id === id);
  if (i < 0) return t;
  const [s] = slots.splice(i, 1);
  const j = dir === "front" ? slots.length : dir === "back" ? 0 : Math.max(0, Math.min(slots.length, i + dir));
  slots.splice(j, 0, s);
  return { ...t, slots };
}

/** Texto nuevo centrado en la parte superior. */
export function newText(t: Template): TextLayer {
  return {
    id: nextSlotId(t, "text"),
    text: "{title}",
    rect: { x: 0.08, y: 0.08, w: 0.84, h: 0.12 },
    font: "Montserrat",
    size: 80,
    weight: 900,
    color: "#ffffff",
    align: "center",
    uppercase: true,
    stroke: { width: 8, color: "#000000" },
    shadow: true,
  };
}

/** Logo nuevo: abajo a la derecha, con la proporción de la imagen, como marca de agua. */
export function newImage(t: Template, asset: string, imgW: number, imgH: number): ImageLayer {
  const wPx = t.canvas.w * 0.28;
  const hPx = Math.min(t.canvas.h * 0.12, (wPx * imgH) / Math.max(1, imgW));
  const w = (hPx * imgW) / Math.max(1, imgH) / t.canvas.w;
  const h = hPx / t.canvas.h;
  return { id: nextSlotId(t, "logo"), asset, rect: { x: 0.96 - w, y: 0.86 - h, w, h }, opacity: 0.9, radius: 0, fit: "contain" };
}

/** Banner de redes nuevo: abajo, con las redes que ya tengan usuario (o Twitch y TikTok). */
export function newSocial(t: Template, platforms: string[]): SocialLayer {
  const list = platforms.length ? platforms : ["twitch", "tiktok"];
  const h = Math.min(0.3, 0.05 * list.length);
  return {
    id: nextSlotId(t, "redes"),
    platforms: list,
    rect: { x: 0.08, y: 0.92 - h, w: 0.84, h },
    layout: "column",
    style: "pill",
    size: 44,
    color: "#ffffff",
    background: "#000000",
    opacity: 0.6,
    iconColor: "brand",
  };
}
