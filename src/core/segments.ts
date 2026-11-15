/**
 * Cortes dentro del clip: en cada corte cambia la plantilla y puede empezar un zoom de énfasis.
 * Tiempos en segundos absolutos del video. Funciones puras.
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
}

export interface Segment {
  start: number;
  end: number;
  templateId: string;
  zoom?: Zoom;
  /** Corte que abre el tramo (null = el tramo inicial). */
  cutId: string | null;
}

/** Duración de la animación de entrada del zoom. */
export const ZOOM_DURATION = 0.35;
export const MIN_SEGMENT = 0.5;

/** Tramos del clip [inPoint, outPoint] según los cortes (ignora los que caen fuera o muy pegados). */
export function buildSegments(cuts: Cut[], base: { templateId: string; zoom?: Zoom }, inPoint: number, outPoint: number): Segment[] {
  const inside = [...cuts]
    .filter((c) => c.time > inPoint + MIN_SEGMENT / 2 && c.time < outPoint - MIN_SEGMENT / 2)
    .sort((a, b) => a.time - b.time);
  const segs: Segment[] = [{ start: inPoint, end: outPoint, templateId: base.templateId, zoom: base.zoom, cutId: null }];
  for (const c of inside) {
    const prev = segs[segs.length - 1];
    if (c.time - prev.start < MIN_SEGMENT / 2) continue;
    prev.end = c.time;
    segs.push({ start: c.time, end: outPoint, templateId: c.templateId, zoom: c.zoom, cutId: c.id });
  }
  return segs;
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
