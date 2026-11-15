import { describe, expect, it } from "vitest";
import { buildProject, parseProject, projectFileName, pushRecent, usedTemplateIds, type ProjectData } from "./project";
import { DEFAULT_CROPS, PRESETS } from "./template/presets";

const data: ProjectData = {
  videoPath: String.raw`D:\Gameplays\stream.mp4`,
  inPoint: 34.5,
  outPoint: 64.5,
  templateId: "split-cam-top",
  templates: [PRESETS[0], PRESETS[3]],
  crops: { "split-cam-top": DEFAULT_CROPS },
  clipTitle: "¡Qué jugada! 🔥",
  cuts: [{ id: "c1", time: 50, templateId: "reaction", zoom: { role: "camera", factor: 1.5 } }, { id: "s1", time: 55, templateId: "reaction", removed: true, auto: true }],
  baseTemplateId: "split-cam-top",
  baseRemoved: false,
  baseRemovedAuto: false,
  transcript: { language: "es", words: [{ text: "hola", start: 35, end: 35.4 }] },
  showCaptions: true,
};

describe("proyectos .kproj", () => {
  it("ida y vuelta sin perder nada (tildes y emoji incluidos)", () => {
    const r = parseProject(buildProject(data));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.project).toMatchObject({ ...data, format: "kakera-clips-project", version: 1 });
  });
  it("un proyecto de una versión anterior con menos campos se abre con valores por defecto", () => {
    const old = { format: "kakera-clips-project", version: 1, videoPath: "a.mp4", inPoint: 0, outPoint: 10, templateId: "split-cam-top" };
    const r = parseProject(JSON.stringify(old));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.project).toMatchObject({ cuts: [], transcript: null, clipTitle: "", showCaptions: true, baseRemoved: false });
  });
  it("errores claros", () => {
    expect(parseProject("{")).toEqual({ ok: false, error: "not_json" });
    expect(parseProject('{"hola":1}')).toEqual({ ok: false, error: "not_project" });
    expect(parseProject(JSON.stringify({ format: "kakera-clips-project", version: 99 }))).toEqual({ ok: false, error: "newer_version" });
    expect(parseProject(JSON.stringify({ format: "kakera-clips-project", version: 1, videoPath: "a", inPoint: 10, outPoint: 5, templateId: "x" }))).toEqual({ ok: false, error: "invalid" });
  });
  it("plantillas usadas, nombre de archivo y recientes", () => {
    expect(usedTemplateIds(data)).toEqual(["split-cam-top", "reaction"]);
    expect(projectFileName(String.raw`D:\Gameplays\2026-11-14 15-45-48.mp4`)).toBe("2026-11-14 15-45-48.kproj");
    expect(pushRecent(["b", "A", "c"], "a", 3)).toEqual(["a", "b", "c"]);
  });
});
