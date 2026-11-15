import { execFileSync } from "node:child_process";
import { mkdtempSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { slotPx, sourcePx } from "../geometry";
import { DEFAULT_CROPS, PRESETS, scaleTemplate } from "../template/presets";
import { Template } from "../template/types";
import { buildFilterGraph, buildRenderArgs, requiredAssets } from "./ffmpeg";
import { findPreset, outputSize, presetBitrate } from "./presets";
import { writeFileSync } from "node:fs";
import { ffconcatList } from "../captions";
import { audioJoinFilter, ffconcatVideos } from "../segments";

const VIDEO = { width: 1920, height: 1080, duration: 10, fps: 60, hasAudio: true, codec: "h264" };

describe("presets", () => {
  it.each(PRESETS.map((p) => [p.id, p]))("%s es válido según el schema", (_, p) => {
    expect(() => Template.parse(p)).not.toThrow();
  });

  it("todos los slots tienen dimensiones pares y caben en el canvas", () => {
    for (const t of PRESETS)
      for (const s of t.slots) {
        const px = slotPx(t, s);
        expect(px.w % 2).toBe(0);
        expect(px.h % 2).toBe(0);
        expect(px.x + px.w).toBeLessThanOrEqual(t.canvas.w);
        expect(px.y + px.h).toBeLessThanOrEqual(t.canvas.h);
      }
  });
});

describe("geometría", () => {
  it("el recorte de origen nunca se sale del video", () => {
    const r = sourcePx({ x: 0.9, y: 0.9, w: 0.5, h: 0.5 }, 1920, 1080);
    expect(r.x + r.w).toBeLessThanOrEqual(1920);
    expect(r.y + r.h).toBeLessThanOrEqual(1080);
  });
});

describe("filter graph", () => {
  it("split clásico: recorta cámara y gameplay del origen", () => {
    const g = buildFilterGraph(PRESETS[0], DEFAULT_CROPS, VIDEO, 60, () => undefined);
    expect(g).toContain("split=2[s0][s1]");
    expect(g).toContain("crop=460:324:1420:22"); // cámara
    expect(g).toContain("crop=1920:1080:0:0"); // gameplay
    expect(g).toContain("[vout]");
  });

  it("cam flotante pide sombra, máscara circular y borde", () => {
    const keys = requiredAssets(PRESETS[1]).map((a) => a.key);
    expect(keys).toEqual(["cam-shadow", "cam-mask", "cam-border"]);
  });
});

// --- Integración: ejecuta FFmpeg real si está disponible ---
const hasFfmpeg = (() => {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!hasFfmpeg)("render real con FFmpeg", () => {
  const dir = mkdtempSync(join(tmpdir(), "kakera-test-"));
  const input = join(dir, "src.mp4");
  execFileSync("ffmpeg", [
    "-y", "-loglevel", "error",
    "-f", "lavfi", "-i", "testsrc2=s=1920x1080:r=60:d=2",
    "-f", "lavfi", "-i", "sine=f=440:d=2",
    "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest", input,
  ]);
  // Assets de prueba (en la app se generan con canvas)
  const asset = (name: string, w: number, h: number) => {
    const p = join(dir, `${name}.png`);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i",
      `color=c=white:s=${w}x${h}`, "-frames:v", "1", p]);
    return p;
  };
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  // Plantilla editada por el usuario: modo "Encajar" con esquinas y borde, fondo desenfocado de la cámara
  const custom: Template = {
    id: "custom-test",
    name: "Personalizada",
    description: "",
    canvas: { w: 1080, h: 1920 },
    background: { type: "blur", role: "camera", strength: 40, dim: 0.2 },
    slots: [
      { id: "game", role: "gameplay", rect: { x: 0.05, y: 0.4, w: 0.9, h: 0.5 }, fit: "contain", style: { radius: 30, border: { width: 6, color: "#ff0000" } } },
      { id: "cam-2", role: "camera", rect: { x: 0.2, y: 0.05, w: 0.6, h: 0.3 }, fit: "contain", style: { radius: 9999 } },
    ],
    socials: [{ id: "redes", platforms: ["twitch", "tiktok"], rect: { x: 0.1, y: 0.92, w: 0.8, h: 0.06 }, layout: "row", style: "pill",
      size: 40, color: "#ffffff", background: "#000000", opacity: 0.6, iconColor: "brand" }],
    images: [{ id: "logo", asset: "abc.png", rect: { x: 0.7, y: 0.9, w: 0.25, h: 0.06 }, opacity: 0.8, radius: 0, fit: "contain" }],
    texts: [
      { id: "title", text: "{title}", rect: { x: 0.05, y: 0.36, w: 0.9, h: 0.03 }, font: "Montserrat", size: 60, weight: 900,
        color: "#fff", align: "center", uppercase: true, shadow: true },
    ],
  };

  it.each([...PRESETS.map((p) => [p.id, p] as const), ["custom (contain)", custom] as const])("%s renderiza un 1080×1920 válido", (_, t) => {
    const assets: Record<string, string> = {};
    for (const a of requiredAssets(t)) assets[a.key] = asset(a.key, a.w, a.h);
    const output = join(dir, `${t.id}.mp4`);
    const args = buildRenderArgs({
      template: t, crops: DEFAULT_CROPS, video: VIDEO, input, output,
      start: 0.5, end: 1.5, fps: 30, encoder: "libx264", assets,
    });
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args]);
    expect(existsSync(output)).toBe(true);
    const probe = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0",
      "-show_entries", "stream=width,height:format=duration", "-of", "json", output]).toString();
    const j = JSON.parse(probe);
    expect(j.streams[0]).toMatchObject({ width: 1080, height: 1920 });
    expect(Number(j.format.duration)).toBeCloseTo(1, 0);
  }, 60_000);

  it("preset ligero: 720×1280 a 30 fps con bitrate objetivo", () => {
    const t = PRESETS[0];
    const preset = findPreset("light");
    const output = join(dir, "light.mp4");
    const args = buildRenderArgs({
      template: t, crops: DEFAULT_CROPS, video: VIDEO, input, output,
      start: 0, end: 1.5, fps: preset.maxFps, encoder: "libx264", assets: {},
      audioBitrate: 128, bitrate: presetBitrate(preset, 1.5, 128), outSize: outputSize(preset, t.canvas),
    });
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args]);
    const j = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0",
      "-show_entries", "stream=width,height,r_frame_rate", "-of", "json", output]).toString());
    expect(j.streams[0]).toMatchObject({ width: 720, height: 1280, r_frame_rate: "30/1" });
  }, 60_000);

  it("subtítulos: secuencia de PNG (ffconcat) aparece y desaparece en su momento", () => {
    // Estado vacío 0–0.5 s, subtítulo rojo 0.5–1 s, vacío 1–1.5 s
    const blank = join(dir, "cap-blank.png");
    const red = join(dir, "cap-red.png");
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=black@0.0:s=400x100,format=rgba", "-frames:v", "1", blank]);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=red:s=400x100,format=rgba", "-frames:v", "1", red]);
    const list = join(dir, "caps.ffconcat");
    writeFileSync(list, ffconcatList([{ file: blank, duration: 0.5 }, { file: red, duration: 0.5 }, { file: blank, duration: 0.5 }]));
    const t = { ...PRESETS[0], background: { type: "color" as const, color: "#000000" } };
    const output = join(dir, "caps.mp4");
    const args = buildRenderArgs({
      template: t, crops: DEFAULT_CROPS, video: VIDEO, input, output,
      start: 0, end: 1.5, fps: 30, encoder: "libx264", assets: {},
      captions: { list, x: 340, y: 900 },
    });
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args]);
    // Color medio del recuadro del subtítulo en 0.25 s, 0.75 s y 1.25 s
    const redAt = (time: number) => {
      const out = execFileSync("ffmpeg", ["-loglevel", "error", "-ss", String(time), "-i", output, "-frames:v", "1",
        "-vf", "crop=200:50:440:925,scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
      return out[0] > 180 && out[1] < 80 && out[2] < 80;
    };
    expect([redAt(0.25), redAt(0.75), redAt(1.25)]).toEqual([false, true, false]);
  }, 60_000);

  it("zoom de énfasis: el gameplay se acerca con la animación (zoompan)", () => {
    const t = PRESETS.find((p) => p.id === "half-half")!;
    const render = (name: string, zoom?: { role: "gameplay"; factor: number }) => {
      const output = join(dir, name);
      const args = buildRenderArgs({
        template: t, crops: DEFAULT_CROPS, video: { ...VIDEO, fps: 30 }, input, output,
        start: 0, end: 1, fps: 30, encoder: "libx264", assets: {}, zoom, noAudio: true,
      });
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args]);
      return output;
    };
    const plain = render("nozoom.mp4");
    const zoomed = render("zoom.mp4", { role: "gameplay", factor: 2 });
    // Diferencia media entre ambos en la mitad inferior (gameplay): ~0 al principio, grande al final
    const diffAt = (time: number) => {
      const frame = (f: string) => execFileSync("ffmpeg", ["-loglevel", "error", "-ss", String(time), "-i", f, "-frames:v", "1",
        "-vf", "crop=1080:960:0:960,scale=54:48", "-f", "rawvideo", "-pix_fmt", "gray", "-"]);
      const a = frame(plain);
      const b = frame(zoomed);
      let d = 0;
      for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]);
      return d / a.length;
    };
    expect(diffAt(0)).toBeLessThan(4);
    expect(diffAt(0.8)).toBeGreaterThan(15);
    // Sin audio
    const streams = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", zoomed]).toString().trim();
    expect(streams).toBe("video");
  }, 60_000);

  it("Shorts 1440p: la plantilla escalada sale a 1440×2560", () => {
    const t = scaleTemplate(PRESETS.find((p) => p.id === "floating-cam")!, 2560 / 1920);
    const assets: Record<string, string> = {};
    for (const a of requiredAssets(t)) assets[a.key] = asset(`hq-${a.key}`, a.w, a.h);
    const output = join(dir, "shorts1440.mp4");
    const preset = findPreset("shorts1440");
    const args = buildRenderArgs({
      template: t, crops: DEFAULT_CROPS, video: VIDEO, input, output, start: 0, end: 1, fps: 30, encoder: "libx264",
      assets, bitrate: presetBitrate(preset, 1, 192), outSize: outputSize(preset, t.canvas),
    });
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args]);
    const j = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", output]).toString());
    expect(j.streams[0]).toMatchObject({ width: 1440, height: 2560 });
  }, 60_000);

  it("quitar tramos: video unido sin recomprimir + audio cortado en los mismos puntos", () => {
    // Se conservan 0–0.5 s y 1.0–1.5 s del clip (se quita 0.5–1.0)
    const t = PRESETS[0];
    const parts = [{ start: 0, end: 0.5 }, { start: 1, end: 1.5 }];
    const files = parts.map((p, i) => {
      const out = join(dir, `keep${i}.mp4`);
      const args = buildRenderArgs({ template: t, crops: DEFAULT_CROPS, video: VIDEO, input, output: out, start: p.start, end: p.end, fps: 30, encoder: "libx264", assets: {}, noAudio: true });
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args]);
      return out;
    });
    const list = join(dir, "keep.ffconcat");
    writeFileSync(list, ffconcatVideos(files));
    const output = join(dir, "kept.mp4");
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list, "-ss", "0", "-t", "1.5", "-i", input,
      "-filter_complex", audioJoinFilter(parts, 0), "-map", "0:v:0", "-map", "[aout]", "-c:v", "copy", "-c:a", "aac", "-movflags", "+faststart", output]);
    const j = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,duration", "-of", "json", output]).toString());
    const v = j.streams.find((s: { codec_type: string }) => s.codec_type === "video");
    const a = j.streams.find((s: { codec_type: string }) => s.codec_type === "audio");
    expect(Number(v.duration)).toBeCloseTo(1, 1);
    expect(Number(a.duration)).toBeCloseTo(1, 1);
    expect(Math.abs(Number(v.duration) - Number(a.duration))).toBeLessThan(0.05);
  }, 60_000);
});
