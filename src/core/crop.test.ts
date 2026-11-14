import { describe, expect, it } from "vitest";
import { drawRect, fitAspect, moveRect, normAspect, resizeRect, zoomRect, type Handle } from "./crop";

const FREE = { vw: 1920, vh: 1080 };
const LOCK = { vw: 1920, vh: 1080, aspect: 1080 / 728 };
const pxAspect = (r: { w: number; h: number }) => (r.w * 1920) / (r.h * 1080);
const inside = (r: { x: number; y: number; w: number; h: number }) => {
  expect(r.x).toBeGreaterThanOrEqual(-1e-9);
  expect(r.y).toBeGreaterThanOrEqual(-1e-9);
  expect(r.x + r.w).toBeLessThanOrEqual(1 + 1e-9);
  expect(r.y + r.h).toBeLessThanOrEqual(1 + 1e-9);
};

describe("moveRect", () => {
  it("no se sale del video", () => {
    inside(moveRect({ x: 0.5, y: 0.5, w: 0.3, h: 0.3 }, 1, 1).rect);
  });
  it("se imanta al centro y avisa la guía", () => {
    const { rect, guides } = moveRect({ x: 0.3, y: 0.1, w: 0.4, h: 0.2 }, 0.005, 0);
    expect(rect.x).toBeCloseTo(0.3);
    expect(guides.x).toEqual([0.5]);
  });
});

describe("resizeRect", () => {
  const start = { x: 0.4, y: 0.3, w: 0.2, h: 0.2 };
  it("libre: el borde este solo cambia el ancho", () => {
    expect(resizeRect(start, "e", 0.1, 0.5, FREE)).toEqual({ ...start, w: 0.30000000000000004 });
  });
  it.each(["n", "s", "e", "w", "nw", "ne", "sw", "se"] as Handle[])(
    "con proporción fija (%s) mantiene aspecto y límites",
    (h) => {
      for (const d of [-0.5, -0.05, 0.05, 0.8]) {
        const r = resizeRect(start, h, d, d, LOCK);
        expect(pxAspect(r)).toBeCloseTo(LOCK.aspect, 5);
        inside(r);
      }
    },
  );
});

describe("zoomRect", () => {
  it("mantiene el punto bajo el cursor", () => {
    const s = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 };
    const r = zoomRect(s, 0.5, 0.4, 0.4);
    expect(r).toEqual({ x: 0.30000000000000004, y: 0.30000000000000004, w: 0.2, h: 0.2 });
  });
  it("no supera el tamaño del video", () => {
    const r = zoomRect({ x: 0.1, y: 0.1, w: 0.5, h: 0.8 }, 10, 0.5, 0.5);
    inside(r);
    expect(r.w / r.h).toBeCloseTo(0.5 / 0.8);
  });
});

describe("fitAspect / drawRect", () => {
  it("fitAspect conserva el centro", () => {
    const r = fitAspect({ x: 0.7, y: 0.05, w: 0.25, h: 0.3 }, LOCK);
    expect(pxAspect(r)).toBeCloseTo(LOCK.aspect, 5);
    expect(r.x + r.w / 2).toBeCloseTo(0.825, 3);
  });
  it("drawRect en cualquier dirección con proporción", () => {
    const r = drawRect(0.9, 0.9, 0.5, 0.2, LOCK);
    expect(pxAspect(r)).toBeCloseTo(LOCK.aspect, 5);
    inside(r);
    expect(normAspect(LOCK)).toBeGreaterThan(0);
  });
});
