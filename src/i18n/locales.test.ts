import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { translate } from "./index";

const dir = join(__dirname, "locales");
const load = (f: string) => JSON.parse(readFileSync(join(dir, f), "utf8"));
const ref = load("es.json");
const files = readdirSync(dir).filter((f) => f.endsWith(".json") && f !== "es.json");

function leaves(o: any, p = ""): Record<string, string> {
  return Object.entries(o).reduce<Record<string, string>>((acc, [k, v]) => {
    if (typeof v === "string") acc[p + k] = v;
    else Object.assign(acc, leaves(v, `${p}${k}.`));
    return acc;
  }, {});
}
const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();

describe.each(files)("idioma %s", (file) => {
  const a = leaves(ref);
  const b = leaves(load(file));
  it("tiene todas las claves de es.json y ninguna sobrante", () => {
    expect(Object.keys(b).sort()).toEqual(Object.keys(a).sort());
  });
  it("conserva las variables {x} de cada texto", () => {
    for (const k of Object.keys(a)) if (b[k]) expect(vars(b[k]), k).toEqual(vars(a[k]));
  });
});

describe("translate", () => {
  it("interpola variables y cae a español si falta el idioma", () => {
    expect(translate("en", "crop.upscaled", { factor: 2.5 })).toBe("Upscaled ×2.5");
    expect(translate("xx", "app.openVideo")).toBe("Abrir video");
    expect(translate("en", "no.existe")).toBe("no.existe");
  });
});
