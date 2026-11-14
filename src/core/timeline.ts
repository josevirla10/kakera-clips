/**
 * Lógica pura de la línea de tiempo: rango del clip (entrada/salida) y ventana visible (zoom).
 * Todo en segundos.
 */

export interface Span {
  start: number;
  end: number;
}

export const MIN_CLIP = 0.5;
/** La ventana visible nunca muestra menos de esto (zoom máximo). */
export const MIN_VIEW = 3;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const len = (s: Span) => s.end - s.start;

/** Desplaza el clip conservando su duración. */
export function moveRange(r: Span, dt: number, duration: number): Span {
  const l = Math.min(len(r), duration);
  const start = clamp(r.start + dt, 0, duration - l);
  return { start, end: start + l };
}

/** Mueve un borde a `t` (con imán a `snaps`), sin cruzar el otro borde. */
export function resizeEdge(r: Span, edge: "start" | "end", t: number, duration: number, snaps: number[] = [], tol = 0): Span {
  const s = snapTo(t, snaps, tol);
  if (edge === "start") return { start: clamp(s, 0, r.end - MIN_CLIP), end: r.end };
  return { start: r.start, end: clamp(s, r.start + MIN_CLIP, duration) };
}

/** Alarga o acorta el clip alrededor de `anchor` (rueda del ratón). */
export function scaleRange(r: Span, factor: number, anchor: number, duration: number): Span {
  const l = len(r);
  const nl = clamp(l * factor, MIN_CLIP, duration);
  const k = l > 0 ? clamp((anchor - r.start) / l, 0, 1) : 0.5;
  const start = clamp(anchor - k * nl, 0, duration - nl);
  return { start, end: start + nl };
}

export function snapTo(t: number, targets: number[], tol: number): number {
  let best = t;
  let dist = tol;
  for (const x of targets) {
    const d = Math.abs(x - t);
    if (d <= dist) {
      dist = d;
      best = x;
    }
  }
  return best;
}

/** Zoom de la ventana visible alrededor de `anchor`. factor < 1 acerca. */
export function zoomView(v: Span, factor: number, anchor: number, duration: number): Span {
  const minView = Math.min(MIN_VIEW, duration);
  const nl = clamp(len(v) * factor, minView, duration);
  const k = clamp((anchor - v.start) / len(v), 0, 1);
  const start = clamp(anchor - k * nl, 0, duration - nl);
  return { start, end: start + nl };
}

export function panView(v: Span, dt: number, duration: number): Span {
  return moveRange(v, dt, duration);
}

/** Ventana centrada en el clip con margen (botón "Ajustar al clip"). */
export function fitView(r: Span, duration: number): Span {
  const pad = Math.max(len(r) * 0.25, 1);
  const nl = clamp(len(r) + pad * 2, Math.min(MIN_VIEW, duration), duration);
  const start = clamp(r.start - (nl - len(r)) / 2, 0, duration - nl);
  return { start, end: start + nl };
}

/** Desplaza la ventana lo mínimo para que `t` quede visible (seguir el cabezal). */
export function followView(v: Span, t: number, duration: number): Span {
  if (t >= v.start && t <= v.end) return v;
  const l = len(v);
  const start = clamp(t < v.start ? t - l * 0.1 : t - l * 0.9, 0, duration - l);
  return { start, end: start + l };
}

const STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];

/** Marcas de la regla: paso "redondo" para que haya unas `target` marcas visibles. */
export function ticks(v: Span, target = 8): { step: number; marks: number[] } {
  const step = STEPS.find((s) => len(v) / s <= target) ?? 7200;
  const marks: number[] = [];
  for (let t = Math.ceil(v.start / step) * step; t <= v.end + 1e-9; t += step) marks.push(+t.toFixed(3));
  return { step, marks };
}

/** Formato corto para la regla: 45s · 2:30 · 1:05:00 */
export function fmtRuler(t: number): string {
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const ss = Number.isInteger(s) ? String(s) : s.toFixed(1);
  if (h) return `${h}:${String(m).padStart(2, "0")}:${ss.padStart(2, "0")}`;
  if (m) return `${m}:${ss.padStart(2, "0")}`;
  return `${ss}s`;
}
