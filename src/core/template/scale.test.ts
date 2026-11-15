import { describe, expect, it } from "vitest";
import { slotPx } from "../geometry";
import { PRESETS, scaleTemplate } from "./presets";

describe("scaleTemplate (Shorts 1440p)", () => {
  const cam = PRESETS.find((p) => p.id === "floating-cam")!;
  const titled = PRESETS.find((p) => p.id === "titled")!;
  const k = 2560 / 1920;
  it("lienzo 1440×2560 y tamaños en píxeles ×4/3", () => {
    const s = scaleTemplate(cam, k);
    expect(s.canvas).toEqual({ w: 1440, h: 2560 });
    expect(s.slots[1].style.border!.width).toBeCloseTo(8 * k, 1);
    expect(s.slots[1].style.shadow!.blur).toBeCloseTo(40 * k, 1);
    const t = scaleTemplate(titled, k);
    expect(t.texts[0].size).toBeCloseTo(88 * k, 1);
    expect(t.texts[0].stroke!.width).toBeCloseTo(10 * k, 1);
  });
  it("las posiciones (normalizadas) no cambian y los slots crecen en proporción", () => {
    const s = scaleTemplate(cam, k);
    expect(s.slots[1].rect).toEqual(cam.slots[1].rect);
    expect(slotPx(s, s.slots[0]).w).toBe(1440);
  });
  it("factor 1 devuelve la misma plantilla", () => {
    expect(scaleTemplate(cam, 1)).toBe(cam);
  });
});
