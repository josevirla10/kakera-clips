import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve(null)) }));
const { buildFileName, mergeSettings, DEFAULT_SETTINGS } = await import("./settings");

describe("mergeSettings", () => {
  it("completa claves faltantes y conserva las guardadas", () => {
    const s = mergeSettings({ export: { quality: "high" }, editor: { aspectLock: { gameplay: true } } });
    expect(s.export.quality).toBe("high");
    expect(s.export.fps).toBe(DEFAULT_SETTINGS.export.fps);
    expect(s.editor.aspectLock).toEqual({ camera: true, gameplay: true });
  });
  it("tolera basura", () => {
    expect(mergeSettings("roto")).toEqual(DEFAULT_SETTINGS);
    expect(mergeSettings({ general: { theme: "nope" } }).general.theme).toBe("auto");
    expect(mergeSettings({ general: { theme: "neon", accent: "twitch" } }).general).toEqual({ lang: "es", theme: "neon", uiScale: 1 });
  });
});

describe("buildFileName", () => {
  const now = new Date(2026, 10, 14, 9, 5, 7);
  it("reemplaza variables", () => {
    expect(buildFileName("{name}-{template}-{date}_{time}", { name: "vod", template: "split", start: 0, end: 1, now }))
      .toBe("vod-split-2026-11-14_090507.mp4");
    expect(buildFileName("{in}-{out}", { name: "x", template: "y", start: 65, end: 125.4, now })).toBe("1m05s-2m05s.mp4");
  });
  it("limpia caracteres inválidos en Windows y usa el patrón por defecto si está vacío", () => {
    expect(buildFileName('a:b?"c', { name: "n", template: "t", start: 0, end: 0, now })).toBe("a_b__c.mp4");
    expect(buildFileName("  ", { name: "n", template: "t", start: 0, end: 0, now })).toBe("n-t-2026-11-14.mp4");
  });
});
