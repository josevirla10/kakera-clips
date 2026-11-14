import { describe, expect, it } from "vitest";
import { REQUIRED_COLORS, resolveTheme, THEMES, themeName } from "./index";

const COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|linear-gradient\(.+\))$/i;

describe.each(THEMES.map((t) => [t.id, t] as const))("tema %s", (_, theme) => {
  it("tiene todos los colores de la referencia y ninguno desconocido", () => {
    const keys = Object.keys(theme.colors).filter((k) => k !== "accent-gradient");
    expect(keys.sort()).toEqual([...REQUIRED_COLORS].sort());
  });
  it("todos los valores son colores CSS válidos", () => {
    for (const [k, v] of Object.entries(theme.colors)) expect(v, k).toMatch(COLOR);
  });
  it("declara modo y nombre en inglés o español", () => {
    expect(["light", "dark"]).toContain(theme._meta.mode);
    expect(theme._meta.name.en ?? theme._meta.name.es).toBeTruthy();
  });
});

describe("resolución", () => {
  it("ids inexistentes caen al tema por defecto", () => {
    expect(resolveTheme("no-existe").id).toBe("medianoche");
  });
  it("hay al menos un tema claro y uno oscuro", () => {
    expect(THEMES.some((t) => t._meta.mode === "light")).toBe(true);
    expect(THEMES.some((t) => t._meta.mode === "dark")).toBe(true);
  });
  it("el nombre usa el idioma pedido con respaldo", () => {
    const t = THEMES.find((x) => x.id === "claro")!;
    expect(themeName(t, "en")).toBe("Daylight");
    expect(themeName(t, "pt")).toBe("Daylight");
  });
});
