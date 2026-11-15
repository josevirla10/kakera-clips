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
