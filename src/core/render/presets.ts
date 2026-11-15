/**
 * Presets de exportación: resolución, fps y bitrate pensados para cada destino.
 * Las duraciones máximas son orientativas (las plataformas las cambian): solo generan un aviso.
 */

export interface ExportPreset {
  id: string;
  /** Alto de salida; el ancho se deriva del canvas 9:16. Por encima del canvas, la plantilla se escala. */
  height: 2560 | 1920 | 1280;
  /** Tope de fps (si el usuario elige más, se baja a este). */
  maxFps: 30 | 60;
  /** Tope de bitrate de video en kbps (manteniendo la calidad elegida por debajo). */
  maxBitrateK?: number;
  /** Tamaño objetivo del archivo en MB: el bitrate se calcula según la duración. */
  targetSizeMB?: number;
  /** Duración recomendada máxima en segundos (aviso, no bloquea). */
  maxDuration?: number;
  /** Sufijo del nombre de archivo cuando se exportan varios presets a la vez. */
  suffix: string;
}

export const EXPORT_PRESETS: ExportPreset[] = [
  { id: "best", height: 1920, maxFps: 60, suffix: "hq" },
  { id: "tiktok", height: 1920, maxFps: 60, maxBitrateK: 16000, maxDuration: 600, suffix: "tiktok" },
  { id: "shorts", height: 1920, maxFps: 60, maxBitrateK: 16000, maxDuration: 180, suffix: "shorts" },
  // Para streams de 1440p o más: YouTube trata mejor los Shorts subidos por encima de 1080p
  { id: "shorts1440", height: 2560, maxFps: 60, maxBitrateK: 30000, maxDuration: 180, suffix: "shorts1440" },
  { id: "reels", height: 1920, maxFps: 30, maxBitrateK: 10000, maxDuration: 180, suffix: "reels" },
  { id: "light", height: 1280, maxFps: 30, targetSizeMB: 10, suffix: "light" },
];

export const findPreset = (id: string) => EXPORT_PRESETS.find((p) => p.id === id) ?? EXPORT_PRESETS[0];

export interface Bitrate {
  /** Bitrate fijo (modo tamaño objetivo). */
  targetK?: number;
  /** Tope (modo calidad constante con límite). */
  maxK?: number;
}

const MIN_VIDEO_K = 300;

/** Bitrate de video para alcanzar `sizeMB` con `duration` segundos y audio de `audioK` kbps (5 % de margen). */
export function bitrateForSize(sizeMB: number, duration: number, audioK: number): number {
  const totalK = (sizeMB * 8 * 1000 * 0.95) / Math.max(0.5, duration);
  return Math.max(MIN_VIDEO_K, Math.floor(totalK - audioK));
}

export function presetBitrate(p: ExportPreset, duration: number, audioK: number): Bitrate {
  if (p.targetSizeMB) return { targetK: bitrateForSize(p.targetSizeMB, duration, audioK) };
  if (p.maxBitrateK) return { maxK: p.maxBitrateK };
  return {};
}

/** Factor para escalar la plantilla si el preset pide más resolución que su canvas (1 = no escalar). */
export const presetScale = (p: ExportPreset, canvas: { h: number }) => (p.height > canvas.h ? p.height / canvas.h : 1);

/** Tamaño de salida en píxeles para un canvas dado. */
export function outputSize(p: ExportPreset, canvas: { w: number; h: number }): { w: number; h: number } {
  if (p.height >= canvas.h) return { w: canvas.w, h: canvas.h };
  const w = Math.round((canvas.w * p.height) / canvas.h / 2) * 2;
  return { w, h: p.height };
}

export const exceedsDuration = (p: ExportPreset, duration: number) => !!p.maxDuration && duration > p.maxDuration;
