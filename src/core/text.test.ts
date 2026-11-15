import { describe, expect, it } from "vitest";
import { fitText, fontWeight, LINE_HEIGHT, resolveText, wrapLines } from "./text";
import type { TextLayer } from "./template/types";

// Medida falsa: cada carácter ocupa 0.6 × tamaño
const measureAt = (size: number) => (s: string) => [...s].length * size * 0.6;
const layer = (p: Partial<TextLayer> = {}): TextLayer => ({
  id: "t", text: "{title}", rect: { x: 0, y: 0, w: 1, h: 0.1 }, font: "Montserrat", size: 100, weight: 900,
  color: "#fff", align: "center", uppercase: false, shadow: false, ...p,
});

describe("resolveText", () => {
  it("reemplaza variables y aplica mayúsculas", () => {
    expect(resolveText(layer({ uppercase: true }), { title: "qué jugada" })).toBe("QUÉ JUGADA");
    expect(resolveText(layer({ text: "Hola {title}!" }), { title: "chat" })).toBe("Hola chat!");
  });
  it("variable vacía desaparece; desconocida se deja", () => {
    expect(resolveText(layer(), {})).toBe("");
    expect(resolveText(layer({ text: "{otra}" }), { title: "x" })).toBe("{otra}");
  });
});

describe("wrapLines", () => {
  const m = measureAt(10); // 6 px por carácter
  it("reparte por palabras sin pasarse del ancho", () => {
    const lines = wrapLines("uno dos tres cuatro", 60, m); // 10 caracteres por línea
    expect(lines).toEqual(["uno dos", "tres", "cuatro"]);
    for (const l of lines) expect(m(l)).toBeLessThanOrEqual(60);
  });
  it("respeta los saltos de línea y corta palabras larguísimas", () => {
    expect(wrapLines("a\nb", 600, m)).toEqual(["a", "b"]);
    expect(wrapLines("abcdefghijkl", 30, m)).toEqual(["abcde", "fghij", "kl"]);
  });
});

describe("fitText", () => {
  it("si cabe, conserva el tamaño", () => {
    const r = fitText("hola", layer(), { w: 1000, h: 200 }, measureAt);
    expect(r).toEqual({ size: 100, lines: ["hola"] });
  });
  it("título largo: reduce el tamaño hasta que cabe en la caja", () => {
    const box = { w: 900, h: 300 };
    const r = fitText("este es un título bastante largo para la caja", layer(), box, measureAt);
    expect(r.size).toBeLessThan(100);
    expect(r.lines.length * r.size * LINE_HEIGHT).toBeLessThanOrEqual(box.h);
    for (const l of r.lines) expect(measureAt(r.size)(l)).toBeLessThanOrEqual(box.w);
  });
  it("el contorno resta espacio", () => {
    const a = fitText("palabra palabra", layer(), { w: 960, h: 130 }, measureAt);
    const b = fitText("palabra palabra", layer({ stroke: { width: 30, color: "#000" } }), { w: 960, h: 130 }, measureAt);
    expect(b.size).toBeLessThanOrEqual(a.size);
  });
});

describe("fontWeight", () => {
  it("usa el grosor disponible más cercano", () => {
    expect(fontWeight("Bebas Neue", 900)).toBe(400);
    expect(fontWeight("Montserrat", 800)).toBe(900);
  });
});
