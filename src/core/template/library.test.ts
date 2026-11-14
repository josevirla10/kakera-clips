import { describe, expect, it } from "vitest";
import { buildTemplates, duplicateTemplate, EMPTY_LIBRARY, parseLibrary, putTemplate, removeTemplate } from "./library";
import { PRESETS } from "./presets";

const split = PRESETS[0];

describe("biblioteca", () => {
  it("un override reemplaza al preset en su sitio y ↺ lo quita", () => {
    const edited = { ...split, slots: split.slots.map((s) => ({ ...s, style: { radius: 50 } })) };
    let lib = putTemplate(EMPTY_LIBRARY, edited);
    expect(buildTemplates(lib)[0].slots[0].style.radius).toBe(50);
    lib = removeTemplate(lib, split.id);
    expect(buildTemplates(lib)[0]).toBe(split);
  });

  it("duplicar crea una propia con id nuevo al final", () => {
    const { lib, id } = duplicateTemplate(EMPTY_LIBRARY, split, "Mi split", 1000);
    const list = buildTemplates(lib);
    expect(list.at(-1)).toMatchObject({ id, name: "Mi split" });
    expect(id).not.toBe(split.id);
    // La copia es independiente
    lib.custom[0].slots[0].rect.x = 0.5;
    expect(split.slots[0].rect.x).toBe(0);
  });

  it("editar y borrar propias", () => {
    let { lib, id } = duplicateTemplate(EMPTY_LIBRARY, split, "A", 1);
    lib = putTemplate(lib, { ...lib.custom[0], name: "B" });
    expect(lib.custom[0].name).toBe("B");
    lib = removeTemplate(lib, id);
    expect(lib.custom).toEqual([]);
  });

  it("parseLibrary descarta inválidas, duplicadas y overrides de ids desconocidos", () => {
    const good = { ...split, id: "custom-a", name: "ok" };
    const lib = parseLibrary({
      overrides: { [split.id]: split, inventado: split },
      custom: [good, good, { id: "roto" }],
    });
    expect(Object.keys(lib.overrides)).toEqual([split.id]);
    expect(lib.custom.map((c) => c.id)).toEqual(["custom-a"]);
    expect(parseLibrary(null)).toEqual({ overrides: {}, custom: [] });
  });
});
