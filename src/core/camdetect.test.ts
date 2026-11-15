import { describe, expect, it } from "vitest";
import { cameraCropFromFace, pickWebcamFace, sampleTimes, type Face } from "./camdetect";

const face = (x: number, y: number, frame: number, score = 0.9, s = 0.06): Face => ({ box: { x, y, w: s, h: s * 1.7 }, score, frame });

describe("pickWebcamFace", () => {
  it("elige la cara que se repite en el mismo sitio, no las del juego", () => {
    const faces = [
      // webcam arriba a la derecha en los 6 fotogramas (con ligero movimiento)
      ...[0, 1, 2, 3, 4, 5].map((f) => face(0.85 + f * 0.002, 0.1, f)),
      // caras del juego en sitios distintos
      face(0.3, 0.5, 1, 0.95, 0.1), face(0.6, 0.4, 3, 0.97, 0.12), face(0.2, 0.7, 4),
    ];
    const r = pickWebcamFace(faces)!;
    expect(r.x).toBeGreaterThan(0.84);
    expect(r.y).toBeCloseTo(0.1, 2);
  });
  it("ignora detecciones dudosas y devuelve null si no hay caras", () => {
    expect(pickWebcamFace([face(0.5, 0.5, 0, 0.2)])).toBeNull();
    expect(pickWebcamFace([])).toBeNull();
  });
});

describe("cameraCropFromFace", () => {
  const vw = 1920;
  const vh = 1080;
  it("respeta la proporción del espacio y no se sale del video", () => {
    const r = cameraCropFromFace({ x: 0.88, y: 0.05, w: 0.05, h: 0.09 }, 1080 / 728, vw, vh);
    expect((r.w * vw) / (r.h * vh)).toBeCloseTo(1080 / 728, 5);
    expect(r.x + r.w).toBeLessThanOrEqual(1 + 1e-9);
    expect(r.y).toBeGreaterThanOrEqual(0);
    // La cara queda dentro del recorte
    expect(r.x).toBeLessThanOrEqual(0.88);
    expect(r.x + r.w).toBeGreaterThanOrEqual(0.93);
  });
  it("cara enorme (cámara a pantalla completa): recorte limitado al video", () => {
    const r = cameraCropFromFace({ x: 0.3, y: 0.2, w: 0.4, h: 0.6 }, 9 / 16, vw, vh);
    expect(r.h).toBeLessThanOrEqual(1);
    expect(r.w).toBeLessThanOrEqual(1);
  });
});

describe("sampleTimes", () => {
  it("reparte dentro del clip sin tocar los extremos", () => {
    const ts = sampleTimes(10, 22, 6);
    expect(ts).toEqual([11, 13, 15, 17, 19, 21]);
  });
});

import { mergeDetections, rankWebcamFaces, tileRects, wideSampleTimes } from "./camdetect";

describe("rankWebcamFaces (caso real: personaje del juego grande en el centro)", () => {
  const f = (x: number, y: number, w: number, frame: number, score = 0.8): Face => ({ box: { x, y, w, h: w * 1.4 }, score, frame });
  it("prefiere la webcam pequeña en la esquina aunque la cara del juego tenga más confianza", () => {
    const faces = [
      // webcam arriba a la derecha en 10 de 10 fotogramas (todo el video)
      ...Array.from({ length: 10 }, (_, i) => f(0.9, 0.1, 0.03, i, 0.6)),
      // personaje grande y centrado en los 4 fotogramas del clip (escena larga), muy seguro
      ...[0, 1, 2, 3].map((i) => f(0.35, 0.25, 0.25, i, 0.98)),
    ];
    const ranked = rankWebcamFaces(faces, 10);
    expect(ranked[0].x).toBeGreaterThan(0.85);
    expect(ranked[1].x).toBeCloseTo(0.35, 1); // la otra queda como alternativa ("Probar otra")
  });
  it("une detecciones solapadas de la misma cara en un fotograma", () => {
    const merged = mergeDetections([f(0.5, 0.5, 0.1, 0, 0.9), f(0.505, 0.5, 0.1, 0, 0.7), f(0.5, 0.5, 0.1, 1, 0.8)]);
    expect(merged).toHaveLength(2);
  });
  it("zonas 3×3 que cubren todo el fotograma y muestras por todo el video", () => {
    const tiles = tileRects();
    expect(tiles).toHaveLength(9);
    expect(Math.max(...tiles.map((t) => t.x + t.w))).toBe(1);
    const ts = wideSampleTimes(1000, 8);
    expect(ts[0]).toBeGreaterThan(30);
    expect(ts[7]).toBeLessThan(970);
  });
});

import { findOverlayBox, type GrayFrame } from "./camdetect";

describe("findOverlayBox", () => {
  // Fotogramas sintéticos 400×225: juego = ruido distinto en cada fotograma; webcam = recuadro fijo con marco
  const W = 400, H = 225;
  const box = { x0: 330, y0: 0, x1: 400, y1: 60 }; // webcam pegada arriba a la derecha
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const frame = (): GrayFrame => {
    const d = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const inCam = x >= box.x0 && y < box.y1;
      d[y * W + x] = inCam ? 120 + rnd() * 30 : rnd() * 255;
      if ((x === box.x0 || x === box.x0 + 1) && y < box.y1) d[y * W + x] = 200; // marco vertical
      if ((y === box.y1 || y === box.y1 + 1) && x >= box.x0) d[y * W + x] = 200; // marco horizontal
    }
    return { data: d, w: W, h: H };
  };
  const frames = Array.from({ length: 10 }, frame);
  it("encuentra el recuadro de la webcam alrededor de la cara (aunque el juego tenga mucho detalle)", () => {
    const face = { x: 350 / W, y: 12 / H, w: 20 / W, h: 26 / H };
    const r = findOverlayBox(frames, face)!;
    expect(r).not.toBeNull();
    expect(r.x * W).toBeGreaterThanOrEqual(330);
    expect(r.x * W).toBeLessThanOrEqual(334);
    expect(r.x + r.w).toBeCloseTo(1, 2);
    expect(r.y).toBe(0);
    expect(r.y * H + r.h * H).toBeGreaterThanOrEqual(56);
    expect(r.y * H + r.h * H).toBeLessThanOrEqual(61);
  });
  it("sin marco claro devuelve null (se usa el recorte alrededor de la cara)", () => {
    const noise = Array.from({ length: 6 }, () => {
      const d = new Uint8Array(W * H);
      for (let i = 0; i < d.length; i++) d[i] = rnd() * 255;
      return { data: d, w: W, h: H };
    });
    expect(findOverlayBox(noise, { x: 0.45, y: 0.4, w: 0.05, h: 0.1 })).toBeNull();
  });
});
