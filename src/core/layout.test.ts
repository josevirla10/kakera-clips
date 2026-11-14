import { describe, expect, it } from "vitest";
import { moveSlot, newSlot, nextSlotId, reorderSlot, resizeSlot, snapTargets } from "./layout";
import { PRESETS } from "./template/presets";

const split = PRESETS.find((p) => p.id === "split-cam-top")!;
const CANVAS = { w: 1080, h: 1920 };
const TOL = 0.01;

describe("snapTargets", () => {
  it("incluye bordes del canvas y de los otros slots", () => {
    const t = snapTargets(split, "cam");
    expect(t.y).toContain(0.38); // borde superior del gameplay
    expect(t.x).toContain(0.5);
    expect(t.y).not.toContain(0.19); // centro de la cámara excluida
  });
});

describe("moveSlot", () => {
  it("se imanta al borde de otro slot y devuelve la guía", () => {
    const start = { x: 0.1, y: 0.1, w: 0.3, h: 0.2 };
    const { rect, guides } = moveSlot(start, 0, 0.075, snapTargets(split, "x"), TOL); // borde inferior → 0.375
    expect(rect.y + rect.h).toBeCloseTo(0.38);
    expect(guides.y).toEqual([0.38]);
  });
  it("sin imán no ajusta y nunca se sale", () => {
    const { rect, guides } = moveSlot({ x: 0.5, y: 0.5, w: 0.4, h: 0.4 }, 0.5, 0.5, null, TOL);
    expect(rect).toEqual({ x: 0.6, y: 0.6, w: 0.4, h: 0.4 });
    expect(guides).toEqual({ x: [], y: [] });
  });
});

describe("resizeSlot", () => {
  it("con proporción conserva la forma en píxeles", () => {
    const start = { x: 0.2, y: 0.2, w: 0.4, h: 0.225 }; // cuadrado en 1080×1920
    const { rect } = resizeSlot(start, "se", 0.1, 0, CANVAS, true, null, TOL);
    expect((rect.w * 1080) / (rect.h * 1920)).toBeCloseTo(1, 5);
  });
  it("libre: el borde que se mueve se imanta", () => {
    const { rect, guides } = resizeSlot({ x: 0.2, y: 0.2, w: 0.25, h: 0.1 }, "e", 0.047, 0, CANVAS, false, { x: [0.5], y: [] }, TOL);
    expect(rect.x + rect.w).toBeCloseTo(0.5);
    expect(guides.x).toEqual([0.5]);
  });
});

describe("slots", () => {
  it("ids únicos", () => {
    expect(nextSlotId(split, "cam")).toBe("cam-2");
    expect(nextSlotId(split, "extra")).toBe("extra");
  });
  it("slot nuevo de cámara cuadrado y centrado", () => {
    const s = newSlot(split, "camera");
    expect((s.rect.w * 1080) / (s.rect.h * 1920)).toBeCloseTo(1);
    expect(s.rect.x + s.rect.w / 2).toBeCloseTo(0.5);
  });
  it("reordenar capas", () => {
    expect(reorderSlot(split, "cam", "front").slots.map((s) => s.id)).toEqual(["game", "cam"]);
    expect(reorderSlot(split, "game", -1).slots.map((s) => s.id)).toEqual(["game", "cam"]);
  });
});
