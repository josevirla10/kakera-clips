import { describe, expect, it } from "vitest";
import { fitView, fmtRuler, followView, MIN_CLIP, moveRange, resizeEdge, scaleRange, ticks, zoomView } from "./timeline";

const D = 600; // video de 10 min

describe("rango del clip", () => {
  it("mover conserva la duración y no se sale", () => {
    expect(moveRange({ start: 10, end: 40 }, 20, D)).toEqual({ start: 30, end: 60 });
    expect(moveRange({ start: 580, end: 595 }, 50, D)).toEqual({ start: 585, end: 600 });
    expect(moveRange({ start: 5, end: 20 }, -50, D)).toEqual({ start: 0, end: 15 });
  });
  it("los bordes no se cruzan y respetan la duración mínima", () => {
    expect(resizeEdge({ start: 10, end: 40 }, "start", 45, D)).toEqual({ start: 40 - MIN_CLIP, end: 40 });
    expect(resizeEdge({ start: 10, end: 40 }, "end", 700, D)).toEqual({ start: 10, end: D });
  });
  it("el borde se imanta al cabezal", () => {
    expect(resizeEdge({ start: 10, end: 40 }, "end", 50.3, D, [50], 0.5).end).toBe(50);
    expect(resizeEdge({ start: 10, end: 40 }, "end", 51, D, [50], 0.5).end).toBe(51);
  });
  it("la rueda alarga alrededor del cursor", () => {
    expect(scaleRange({ start: 10, end: 30 }, 2, 20, D)).toEqual({ start: 0, end: 40 });
    expect(scaleRange({ start: 10, end: 30 }, 0.001, 20, D).end - 10).toBeGreaterThan(0);
  });
});

describe("ventana visible", () => {
  it("zoom mantiene el instante bajo el cursor", () => {
    const v = zoomView({ start: 0, end: 600 }, 0.5, 300, D);
    expect(v).toEqual({ start: 150, end: 450 });
  });
  it("zoom no baja del mínimo ni pasa del total", () => {
    expect(zoomView({ start: 0, end: 600 }, 0.0001, 100, D).end - zoomView({ start: 0, end: 600 }, 0.0001, 100, D).start).toBe(3);
    expect(zoomView({ start: 100, end: 200 }, 100, 150, D)).toEqual({ start: 0, end: 600 });
  });
  it("ajustar al clip lo deja visible con margen", () => {
    const v = fitView({ start: 300, end: 330 }, D);
    expect(v.start).toBeLessThan(300);
    expect(v.end).toBeGreaterThan(330);
  });
  it("seguir el cabezal desplaza solo cuando sale de la vista", () => {
    const v = { start: 100, end: 200 };
    expect(followView(v, 150, D)).toBe(v);
    expect(followView(v, 250, D)).toEqual({ start: 160, end: 260 });
  });
});

describe("regla", () => {
  it("elige un paso redondo", () => {
    expect(ticks({ start: 0, end: 600 }).step).toBe(120);
    expect(ticks({ start: 10, end: 20 }).marks[0]).toBe(10);
  });
  it("formato corto", () => {
    expect(fmtRuler(45)).toBe("45s");
    expect(fmtRuler(150)).toBe("2:30");
    expect(fmtRuler(3900)).toBe("1:05:00");
  });
});
