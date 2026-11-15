/**
 * Momentos destacados a partir del volumen del audio: picos claramente por encima del volumen
 * "normal" de su alrededor (gritos, risas, explosiones). Funciones puras.
 */

export interface Highlight {
  /** Segundo del pico. */
  time: number;
  /** Cuántos dB supera al volumen normal de alrededor. */
  excess: number;
  /** Puntuación para ordenar (intensidad × duración del pico). */
  score: number;
}

export type Sensitivity = "low" | "medium" | "high";
/** dB por encima de lo normal para considerar un pico. */
export const SENSITIVITY_DB: Record<Sensitivity, number> = { low: 10, medium: 7, high: 4.5 };

/** Mediana móvil (ventana centrada de `win` muestras): el volumen "normal" de cada momento. */
export function rollingMedian(values: number[], win: number): number[] {
  const half = Math.floor(win / 2);
  const out = new Array<number>(values.length);
  for (let i = 0; i < values.length; i++) {
    const a = Math.max(0, i - half);
    const b = Math.min(values.length, i + half + 1);
    const w = values.slice(a, b).sort((x, y) => x - y);
    out[i] = w[Math.floor((w.length - 1) / 2)]; // en ventanas pares, el valor central inferior
  }
  return out;
}

/**
 * Detecta momentos: tramos donde el volumen supera a su mediana de alrededor en `thresholdDb`
 * durante al menos `minDur` segundos. Devuelve los `max` mejores, separados por `minGap` segundos.
 */
export function detectHighlights(
  levels: number[],
  step: number,
  opts: { thresholdDb: number; minDur?: number; minGap?: number; max?: number; baselineSecs?: number; floorDb?: number },
): Highlight[] {
  const { thresholdDb, minDur = 0.8, minGap = 25, max = 15, baselineSecs = 60, floorDb = -50 } = opts;
  if (!levels.length) return [];
  // Para la mediana se reduce la resolución (más rápido en VODs de horas)
  const factor = Math.max(1, Math.round(2 / step));
  const coarse: number[] = [];
  for (let i = 0; i < levels.length; i += factor) coarse.push(Math.max(...levels.slice(i, i + factor)));
  const medCoarse = rollingMedian(coarse, Math.max(3, Math.round(baselineSecs / (step * factor))));
  const base = (i: number) => medCoarse[Math.min(medCoarse.length - 1, Math.floor(i / factor))];

  const found: Highlight[] = [];
  let i = 0;
  while (i < levels.length) {
    const ex = levels[i] - base(i);
    if (ex >= thresholdDb && levels[i] > floorDb) {
      let j = i;
      let peak = i;
      let area = 0;
      while (j < levels.length && levels[j] - base(j) >= thresholdDb * 0.6) {
        if (levels[j] > levels[peak]) peak = j;
        area += levels[j] - base(j);
        j++;
      }
      const dur = (j - i) * step;
      if (dur >= minDur) found.push({ time: peak * step, excess: levels[peak] - base(peak), score: area * step });
      i = j;
    } else i++;
  }
  // Los mejores, sin dos demasiado cerca
  const picked: Highlight[] = [];
  for (const h of found.sort((a, b) => b.score - a.score)) {
    if (picked.length >= max) break;
    if (picked.every((p) => Math.abs(p.time - h.time) >= minGap)) picked.push(h);
  }
  return picked;
}

/** Tramo de clip sugerido alrededor de un pico (por defecto 70 % antes: la jugada y la reacción). */
export function suggestClip(peak: number, length: number, total: number, before = 0.7): { start: number; end: number } {
  const len = Math.min(length, total);
  let start = peak - len * before;
  start = Math.max(0, Math.min(total - len, start));
  return { start, end: start + len };
}

/** Reduce la curva de volumen a `points` valores (máximo de cada tramo) para dibujarla. */
export function downsample(levels: number[], from: number, to: number, points: number): number[] {
  if (!levels.length || to <= from) return [];
  const out: number[] = [];
  const n = to - from;
  for (let k = 0; k < points; k++) {
    const a = from + Math.floor((k * n) / points);
    const b = Math.max(a + 1, from + Math.floor(((k + 1) * n) / points));
    let m = -Infinity;
    for (let i = a; i < b && i < levels.length; i++) if (levels[i] > m) m = levels[i];
    out.push(m === -Infinity ? -100 : m);
  }
  return out;
}
