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
    const segs = buildSegments([cut("x", 5, "b"), cut("y", 10.05, "b"), cut("z", 39.95, "b"), cut("w", 50, "b")], { templateId: "a" }, 10, 40);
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

import { audioJoinFilter, keptDuration, silenceRanges, skipRemoved, snapToFrame } from "./segments";

describe("quitar tramos", () => {
  const segs = buildSegments(
    [cut("a", 15, "t"), { ...cut("b", 20, "t"), removed: true }, cut("c", 25, "t")],
    { templateId: "t", removed: false },
    10,
    40,
  );
  it("marca el tramo quitado y calcula la duración final", () => {
    expect(segs.map((s) => !!s.removed)).toEqual([false, false, true, false]);
    expect(keptDuration(segs)).toBe(25); // 30 s − 5 s quitados
  });
  it("al reproducir salta los tramos quitados", () => {
    expect(skipRemoved(segs, 18)).toBe(18);
    expect(skipRemoved(segs, 22)).toBe(25);
    // Tras saltar a 25 el video puede quedar un fotograma antes: no debe volver a saltar
    expect(skipRemoved(segs, 24.98)).toBe(24.98);
    const tail = buildSegments([{ ...cut("z", 30, "t"), removed: true }], { templateId: "t" }, 10, 40);
    expect(skipRemoved(tail, 35)).toBeNull();
  });
  it("el tramo inicial también se puede quitar", () => {
    const s = buildSegments([cut("a", 15, "t")], { templateId: "t", removed: true }, 10, 40);
    expect(keptDuration(s)).toBe(25);
  });
});

describe("silenceRanges", () => {
  const w = (start: number, end: number) => ({ start, end });
  it("encuentra los silencios largos, con margen junto a la voz", () => {
    const words = [w(10.5, 11), w(11.1, 11.6), w(14, 14.4), w(14.5, 15)];
    const r = silenceRanges(words, 10, 18, 0.8, 0.15);
    // inicio (10–10.5) es corto → no; 11.6–14 → sí con margen; final 15–18 → sí hasta el borde
    expect(r).toEqual([{ start: 11.75, end: 13.85 }, { start: 15.15, end: 18 }]);
  });
  it("sin transcripción no propone nada", () => {
    expect(silenceRanges([], 0, 10, 0.5, 0.1)).toEqual([]);
  });
});

describe("unión de audio", () => {
  it("snapToFrame alinea a fotogramas del clip", () => {
    expect(snapToFrame(10.0451, 10, 30)).toBeCloseTo(10 + 1 / 30, 6);
  });
  it("filtro con asplit, atrim relativo al clip, fundidos y concat", () => {
    const f = audioJoinFilter([{ start: 10, end: 12 }, { start: 15, end: 16 }], 10);
    expect(f).toContain("asplit=2[as0][as1]");
    expect(f).toContain("atrim=start=0.0000:end=2.0000");
    expect(f).toContain("atrim=start=5.0000:end=6.0000");
    expect(f).toContain("concat=n=2:v=0:a=1[aout]");
  });
});
