import { describe, expect, it } from "vitest";
import { buildSegments, ffconcatVideos, segmentAt, ZOOM_DURATION, zoomAt, zoomExpr, zoomRect, type Cut } from "./segments";

describe("ffconcatVideos", () => {
  it("cada tramo una sola vez (sin repetir el último), rutas con barras normales", () => {
    expect(ffconcatVideos([String.raw`C:\t\a.mp4`, String.raw`C:\t\b.mp4`])).toBe("ffconcat version 1.0\nfile 'C:/t/a.mp4'\nfile 'C:/t/b.mp4'\n");
  });
});

const cut = (id: string, time: number, templateId: string, zoom?: Cut["zoom"]): Cut => ({ id, time, templateId, zoom });

describe("buildSegments", () => {
  it("sin cortes: un tramo con la plantilla base", () => {
    expect(buildSegments([], { templateId: "a" }, 10, 40)).toEqual([{ start: 10, end: 40, templateId: "a", zoom: undefined, cutId: null }]);
  });
  it("ordena los cortes y reparte el clip", () => {
    const segs = buildSegments([cut("2", 30, "c"), cut("1", 20, "b", { role: "camera", factor: 1.5 })], { templateId: "a" }, 10, 40);
    expect(segs.map((s) => [s.start, s.end, s.templateId])).toEqual([[10, 20, "a"], [20, 30, "b"], [30, 40, "c"]]);
    expect(segs[1].zoom).toEqual({ role: "camera", factor: 1.5 });
  });
  it("ignora cortes fuera del clip o pegados a los bordes", () => {
    const segs = buildSegments([cut("x", 5, "b"), cut("y", 10.1, "b"), cut("z", 39.9, "b"), cut("w", 50, "b")], { templateId: "a" }, 10, 40);
    expect(segs).toHaveLength(1);
  });
  it("segmentAt encuentra el tramo", () => {
    const segs = buildSegments([cut("1", 20, "b")], { templateId: "a" }, 10, 40);
    expect([segmentAt(segs, 10), segmentAt(segs, 19.9), segmentAt(segs, 20), segmentAt(segs, 39)]).toEqual([0, 0, 1, 1]);
  });
});

describe("zoom", () => {
  it("entra suave y se queda en el factor", () => {
    expect(zoomAt(1.5, 0)).toBe(1);
    expect(zoomAt(1.5, ZOOM_DURATION / 2)).toBeGreaterThan(1.25); // ease-out: más de la mitad a mitad de tiempo
    expect(zoomAt(1.5, ZOOM_DURATION)).toBeCloseTo(1.5);
    expect(zoomAt(1.5, 10)).toBeCloseTo(1.5);
  });
  it("la expresión de FFmpeg da los mismos valores que la vista previa", () => {
    const expr = zoomExpr(1.5);
    for (const t of [0, 0.1, 0.2, 0.35, 2]) {
      // Evaluar la expresión de FFmpeg con JS (mismas funciones)
      const js = expr.replace(/\bit\b/g, String(t)).replace(/pow/g, "Math.pow").replace(/min/g, "Math.min").replace(/max/g, "Math.max");
      expect(Function(`return ${js}`)()).toBeCloseTo(zoomAt(1.5, t), 3);
    }
  });
  it("zoomRect acerca alrededor del centro", () => {
    expect(zoomRect({ x: 0, y: 0, w: 100, h: 50 }, 2)).toEqual({ x: 25, y: 12.5, w: 50, h: 25 });
  });
});
