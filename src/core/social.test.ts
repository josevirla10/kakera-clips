import { describe, expect, it } from "vitest";
import { fitSocial, itemMetrics, PLATFORMS, socialItems } from "./social";

const measure = (t: string, size: number) => [...t].length * size * 0.6;

describe("redes sociales", () => {
  it("las 8 plataformas tienen icono y color", () => {
    expect(PLATFORMS.map((p) => p.id)).toEqual(["twitch", "tiktok", "youtube", "instagram", "kick", "x", "discord", "facebook"]);
    for (const p of PLATFORMS) {
      expect(p.path.length).toBeGreaterThan(50);
      expect(p.color).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
  it("solo muestra las redes elegidas que tienen usuario", () => {
    const items = socialItems({ platforms: ["twitch", "tiktok", "youtube"] }, { twitch: "kakeraclips", youtube: "  ", kick: "x" });
    expect(items.map((i) => [i.p.id, i.text])).toEqual([["twitch", "kakeraclips"]]);
  });
  it("reduce el tamaño hasta que cabe (columna y fila)", () => {
    const items = [{ text: "@unusuariolargo" }, { text: "@otro" }, { text: "@tercero" }];
    const col = fitSocial(items, { size: 60, layout: "column" }, { w: 600, h: 200 }, measure);
    const m = itemMetrics(col);
    expect(items.length * m.h + m.gap * 2).toBeLessThanOrEqual(200);
    const row = fitSocial(items, { size: 60, layout: "row" }, { w: 900, h: 120 }, measure);
    expect(row).toBeLessThan(60);
    expect(fitSocial([{ text: "hi" }], { size: 40, layout: "row" }, { w: 2000, h: 500 }, measure)).toBe(40);
  });
});
