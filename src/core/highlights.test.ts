import { describe, expect, it } from "vitest";
import { detectHighlights, downsample, rollingMedian, SENSITIVITY_DB, suggestClip } from "./highlights";

const STEP = 0.5;
/** VOD sintético de 10 min: charla a -30 dB con ruido, y picos en 2:00 (grito fuerte) y 6:30 (risa). */
function vod(): number[] {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const levels = Array.from({ length: (10 * 60) / STEP }, () => -30 + (rnd() - 0.5) * 4);
  const spike = (t: number, dur: number, db: number) => {
    for (let i = t / STEP; i < (t + dur) / STEP; i++) levels[Math.round(i)] = db;
  };
  spike(120, 3, -12); // grito: +18 dB durante 3 s
  spike(390, 2, -20); // risa: +10 dB durante 2 s
  spike(250, 0.3, -10); // golpe suelto muy corto: no debe contar
  return levels;
}

describe("detectHighlights", () => {
  it("encuentra los picos, el más intenso primero, e ignora golpes sueltos muy cortos", () => {
    const h = detectHighlights(vod(), STEP, { thresholdDb: SENSITIVITY_DB.medium });
    expect(h.map((x) => Math.round(x.time))).toEqual([120, 390]);
    expect(h[0].excess).toBeGreaterThan(15);
  });
  it("la sensibilidad baja descarta el pico flojo", () => {
    const h = detectHighlights(vod(), STEP, { thresholdDb: SENSITIVITY_DB.low });
    expect(h.map((x) => Math.round(x.time))).toEqual([120]);
  });
  it("un stream en general más alto no cambia nada (compara con su propio alrededor)", () => {
    const louder = vod().map((v) => v + 15);
    expect(detectHighlights(louder, STEP, { thresholdDb: 7 }).map((x) => Math.round(x.time))).toEqual([120, 390]);
  });
  it("respeta la separación mínima y el máximo", () => {
    const levels = Array.from({ length: 400 }, (_, i) => (i % 40 < 4 ? -10 : -30));
    const h = detectHighlights(levels, STEP, { thresholdDb: 7, minGap: 50, max: 3 });
    expect(h.length).toBeLessThanOrEqual(3);
    for (let i = 0; i < h.length; i++) for (let j = i + 1; j < h.length; j++) expect(Math.abs(h[i].time - h[j].time)).toBeGreaterThanOrEqual(50);
  });
});

describe("utilidades", () => {
  it("mediana móvil", () => {
    expect(rollingMedian([1, 9, 2, 8, 3], 3)).toEqual([1, 2, 8, 3, 3]);
  });
  it("clip sugerido: 70 % antes del pico y dentro del video", () => {
    expect(suggestClip(100, 30, 600)).toEqual({ start: 79, end: 109 });
    expect(suggestClip(5, 30, 600)).toEqual({ start: 0, end: 30 });
    expect(suggestClip(595, 30, 600)).toEqual({ start: 570, end: 600 });
  });
  it("downsample conserva los picos", () => {
    expect(downsample([-30, -30, -5, -30, -30, -30], 0, 6, 3)).toEqual([-30, -5, -30]);
  });
});
