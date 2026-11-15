import { describe, expect, it } from "vitest";
import { buildKclip, kclipFileName, parseKclip } from "./kclip";
import { PRESETS } from "./presets";
import type { Template } from "./types";

const logo = "abc123.png";
const withLogo: Template = {
  ...PRESETS[0],
  id: "custom-x",
  name: "Mi plantilla",
  images: [{ id: "logo", asset: logo, rect: { x: 0.7, y: 0.9, w: 0.25, h: 0.08 }, opacity: 0.8, radius: 0, fit: "contain" }],
};

describe(".kclip", () => {
  it("ida y vuelta conserva plantilla e imágenes usadas (y descarta las no usadas)", () => {
    const text = buildKclip(withLogo, { [logo]: "AAAA", "fff.png": "BBBB" });
    const r = parseKclip(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.template).toEqual(withLogo);
    expect(r.assets).toEqual({ [logo]: "AAAA" });
  });
  it("no exporta si falta una imagen", () => {
    expect(() => buildKclip(withLogo, {})).toThrow(/missing_assets/);
  });
  it("errores claros al importar", () => {
    expect(parseKclip("no es json")).toEqual({ ok: false, error: "not_json" });
    expect(parseKclip(JSON.stringify({ hola: 1 }))).toEqual({ ok: false, error: "not_kclip" });
    expect(parseKclip(JSON.stringify({ format: "kakera-clips-template", version: 99 }))).toEqual({ ok: false, error: "newer_version" });
    expect(parseKclip(JSON.stringify({ format: "kakera-clips-template", version: 1, template: { id: 1 } }))).toEqual({ ok: false, error: "invalid" });
    // Imagen referenciada pero no incluida
    const broken = JSON.parse(buildKclip(withLogo, { [logo]: "AAAA" }));
    broken.assets = {};
    expect(parseKclip(JSON.stringify(broken))).toEqual({ ok: false, error: "invalid" });
  });
  it("nombre de archivo seguro", () => {
    expect(kclipFileName('Mi: plantilla?')).toBe("Mi_ plantilla_.kclip");
    expect(kclipFileName("  ")).toBe("plantilla.kclip");
  });
});
