/**
 * Cortes dentro del clip: en cada corte cambia la plantilla, puede empezar un zoom de énfasis
 * o el tramo puede quitarse (no sale en el video). Tiempos en segundos absolutos. Funciones puras.
 */
import type { SourceRole } from "./template/types";

export interface Zoom {
  role: SourceRole;
  /** Acercamiento final (1.1 = 10 % más cerca). */
  factor: number;
}

export interface Cut {
  id: string;
  time: number;
  templateId: string;
  zoom?: Zoom;
  /** El tramo que empieza aquí no sale en el video. */
  removed?: boolean;
  /** Creado por "Quitar silencios" (se puede deshacer en bloque). */
  auto?: boolean;
}

export interface Segment {
  start: number;
  end: number;
  templateId: string;
  zoom?: Zoom;
  removed?: boolean;
  /** Corte que abre el tramo (null = el tramo inicial). */
  cutId: string | null;
}

/** Duración de la animación de entrada del zoom. */
export const ZOOM_DURATION = 0.35;
export const MIN_SEGMENT = 0.5;
/** Separación mínima entre cortes (más fino que MIN_SEGMENT para poder quitar silencios cortos). */
const MIN_CUT_GAP = 0.08;

/** Tramos del clip [inPoint, outPoint] según los cortes (ignora los que caen fuera o muy pegados). */
export function buildSegments(
  cuts: Cut[],
  base: { templateId: string; zoom?: Zoom; removed?: boolean },
  inPoint: number,
  outPoint: number,
): Segment[] {
  const inside = [...cuts].filter((c) => c.time > inPoint + MIN_CUT_GAP && c.time < outPoint - MIN_CUT_GAP).sort((a, b) => a.time - b.time);
  const segs: Segment[] = [{ start: inPoint, end: outPoint, templateId: base.templateId, zoom: base.zoom, removed: base.removed, cutId: null }];
  for (const c of inside) {
    const prev = segs[segs.length - 1];
    if (c.time - prev.start < MIN_CUT_GAP) continue;
    prev.end = c.time;
    segs.push({ start: c.time, end: outPoint, templateId: c.templateId, zoom: c.zoom, removed: c.removed, cutId: c.id });
  }
  return segs;
}

/** Tramos que salen en el video. */
export const keptSegments = (segs: Segment[]) => segs.filter((s) => !s.removed);

/** Duración final del clip (sin los tramos quitados). */
export const keptDuration = (segs: Segment[]) => keptSegments(segs).reduce((n, s) => n + (s.end - s.start), 0);

/**
 * Al reproducir: si `t` cae en un tramo quitado, a dónde saltar (inicio del siguiente tramo
 * que se conserva, o null si no queda ninguno). Si `t` está en un tramo conservado, devuelve `t`.
 */
export function skipRemoved(segs: Segment[], t: number): number | null {
  // Tras un salto el navegador ajusta currentTime al fotograma anterior (unos ms antes del
  // destino): con la tolerancia ese instante cuenta como el tramo siguiente y no se vuelve a saltar.
  const i = segmentAt(segs, t + SKIP_TOLERANCE);
  if (!segs[i]?.removed) return t;
  const next = segs.slice(i + 1).find((s) => !s.removed);
  return next ? next.start : null;
}

/** Margen para el ajuste a fotograma tras un salto (> 1 fotograma a 24 fps). */
const SKIP_TOLERANCE = 0.06;

/**
 * Silencios dentro del clip según la transcripción: huecos sin palabras de al menos `minGap`
 * segundos (también al principio y al final), dejando `pad` de margen junto a la voz.
 */
export function silenceRanges(
  words: { start: number; end: number }[],
  inPoint: number,
  outPoint: number,
  minGap: number,
  pad: number,
): { start: number; end: number }[] {
  const ws = words.filter((w) => w.end > inPoint && w.start < outPoint).sort((a, b) => a.start - b.start);
  if (!ws.length) return [];
  const gaps: { start: number; end: number }[] = [];
  let cursor = inPoint;
  for (const w of ws) {
    if (w.start - cursor >= minGap) gaps.push({ start: cursor, end: w.start });
    cursor = Math.max(cursor, w.end);
  }
  if (outPoint - cursor >= minGap) gaps.push({ start: cursor, end: outPoint });
  return gaps
    .map((g) => ({
      // En los bordes del clip no hace falta margen hacia fuera
      start: g.start <= inPoint ? inPoint : g.start + pad,
      end: g.end >= outPoint ? outPoint : g.end - pad,
    }))
    .filter((g) => g.end - g.start >= 0.1);
}

/** Ajusta un instante a la rejilla de fotogramas del clip (evita desfase audio/video al unir tramos). */
export const snapToFrame = (t: number, clipStart: number, fps: number) => clipStart + Math.round((t - clipStart) * fps) / fps;

/**
 * Filtro de FFmpeg que corta el audio (entrada `input`, que empieza en `clipStart`) en los tramos
 * dados y los une con un fundido mínimo en cada unión para que no se oigan chasquidos.
 */
export function audioJoinFilter(parts: { start: number; end: number }[], clipStart: number, input = 1, fade = 0.012): string {
  const n = parts.length;
  const labels = parts.map((_, i) => `[ap${i}]`);
  const f = [`[${input}:a]asplit=${n}${parts.map((_, i) => `[as${i}]`).join("")}`];
  parts.forEach((p, i) => {
    const a = (p.start - clipStart).toFixed(4);
    const b = (p.end - clipStart).toFixed(4);
    const d = p.end - p.start;
    const fd = Math.min(fade, d / 4).toFixed(4);
    f.push(`[as${i}]atrim=start=${a}:end=${b},asetpts=PTS-STARTPTS,afade=t=in:d=${fd},afade=t=out:st=${(d - Number(fd)).toFixed(4)}:d=${fd}${labels[i]}`);
  });
  f.push(`${labels.join("")}concat=n=${n}:v=0:a=1[aout]`);
  return f.join(";");
}

export function segmentAt(segs: Segment[], t: number): number {
  for (let i = segs.length - 1; i >= 0; i--) if (t >= segs[i].start) return i;
  return 0;
}

/** Acercamiento en el instante `elapsed` desde el inicio del tramo (entrada suave, luego fijo). */
export function zoomAt(factor: number, elapsed: number): number {
  const k = Math.min(1, Math.max(0, elapsed / ZOOM_DURATION));
  return 1 + (factor - 1) * (1 - Math.pow(1 - k, 3));
}

/**
 * La misma curva como expresión de FFmpeg para `zoompan` (`it` = segundos desde el inicio del tramo).
 * Va entre comillas simples en el filtro, así que puede llevar comas.
 */
export function zoomExpr(factor: number): string {
  return `1+${(factor - 1).toFixed(4)}*(1-pow(1-min(max(it/${ZOOM_DURATION},0),1),3))`;
}

/** Recorte de origen acercado `z` veces alrededor de su centro (lo que muestra zoompan). */
export function zoomRect<T extends { x: number; y: number; w: number; h: number }>(r: T, z: number): T {
  const w = r.w / z;
  const h = r.h / z;
  return { ...r, x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w, h };
}

/** Lista ffconcat para unir videos (sin duraciones ni repetir el último, a diferencia de las imágenes). */
export function ffconcatVideos(files: string[]): string {
  const q = (p: string) => `'${p.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`;
  return ["ffconcat version 1.0", ...files.map((f) => `file ${q(f)}`)].join("\n") + "\n";
}
