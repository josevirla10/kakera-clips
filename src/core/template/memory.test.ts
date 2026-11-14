import { describe, expect, it } from "vitest";
import { isCustomized, parseMemory, seedCrops } from "./memory";
import { DEFAULT_CROPS, PRESETS } from "./presets";

const cam = { x: 0.1, y: 0.1, w: 0.2, h: 0.2 };

describe("parseMemory", () => {
  it("conserva lo válido y descarta lo dañado", () => {
    const m = parseMemory({
      lastTemplateId: "reaction",
      templates: {
        ok: { crops: { camera: cam, gameplay: DEFAULT_CROPS.gameplay } },
        roto: { crops: { camera: { x: "a" } } },
      },
    });
    expect(m.lastTemplateId).toBe("reaction");
    expect(Object.keys(m.templates)).toEqual(["ok"]);
  });
  it("tolera basura", () => {
    expect(parseMemory(null)).toEqual({ templates: {} });
    expect(parseMemory("x")).toEqual({ templates: {} });
  });
});

describe("seedCrops", () => {
  const video = { width: 1920, height: 1080 };
  it("adapta solo los roles con proporción bloqueada", () => {
    const t = PRESETS.find((p) => p.id === "floating-cam")!; // cámara cuadrada
    const s = seedCrops({ camera: cam, gameplay: DEFAULT_CROPS.gameplay }, t, { camera: true, gameplay: false }, video);
    expect((s.camera.w * 1920) / (s.camera.h * 1080)).toBeCloseTo(1, 2);
    expect(s.gameplay).toEqual(DEFAULT_CROPS.gameplay);
  });
  it("sin video no toca nada", () => {
    const from = { camera: cam, gameplay: DEFAULT_CROPS.gameplay };
    expect(seedCrops(from, PRESETS[0], { camera: true, gameplay: true })).toEqual(from);
  });
});

describe("isCustomized", () => {
  it("distingue recortes de fábrica de los editados", () => {
    expect(isCustomized({ templates: {} }, "a")).toBe(false);
    expect(isCustomized({ templates: { a: { crops: DEFAULT_CROPS } } }, "a")).toBe(false);
    expect(isCustomized({ templates: { a: { crops: { ...DEFAULT_CROPS, camera: cam } } } }, "a")).toBe(true);
  });
});
