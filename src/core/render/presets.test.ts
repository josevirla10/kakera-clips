import { describe, expect, it } from "vitest";
import { encoderArgs } from "./ffmpeg";
import { bitrateForSize, EXPORT_PRESETS, exceedsDuration, findPreset, outputSize, presetBitrate } from "./presets";

describe("presets de exportación", () => {
  it("ids únicos y sufijos únicos", () => {
    expect(new Set(EXPORT_PRESETS.map((p) => p.id)).size).toBe(EXPORT_PRESETS.length);
    expect(new Set(EXPORT_PRESETS.map((p) => p.suffix)).size).toBe(EXPORT_PRESETS.length);
  });
  it("id desconocido cae al primero", () => {
    expect(findPreset("nope").id).toBe("best");
  });
  it("tamaño objetivo: 10 MB en 30 s con audio de 128k", () => {
    const k = bitrateForSize(10, 30, 128);
    // (10·8·1000·0.95)/30 − 128 ≈ 2405 kbps
    expect(k).toBe(2405);
    // El archivo resultante cabe en 10 MB
    expect(((k + 128) * 30) / 8 / 1000).toBeLessThanOrEqual(10);
  });
  it("nunca baja del mínimo en clips largos", () => {
    expect(bitrateForSize(10, 3600, 128)).toBe(300);
  });
  it("salida 720×1280 para el preset ligero", () => {
    expect(outputSize(findPreset("light"), { w: 1080, h: 1920 })).toEqual({ w: 720, h: 1280 });
    expect(outputSize(findPreset("best"), { w: 1080, h: 1920 })).toEqual({ w: 1080, h: 1920 });
  });
  it("aviso de duración", () => {
    expect(exceedsDuration(findPreset("shorts"), 200)).toBe(true);
    expect(exceedsDuration(findPreset("shorts"), 60)).toBe(false);
    expect(exceedsDuration(findPreset("best"), 9999)).toBe(false);
  });
  it("modo de bitrate según preset", () => {
    expect(presetBitrate(findPreset("light"), 30, 128).targetK).toBe(2405);
    expect(presetBitrate(findPreset("tiktok"), 30, 192)).toEqual({ maxK: 16000 });
    expect(presetBitrate(findPreset("best"), 30, 192)).toEqual({});
  });
});

describe("encoderArgs", () => {
  it("tamaño objetivo usa bitrate fijo, no CRF", () => {
    const a = encoderArgs("libx264", "high", { targetK: 2000 });
    expect(a).toContain("-b:v");
    expect(a).not.toContain("-crf");
  });
  it("tope de bitrate mantiene la calidad constante", () => {
    const a = encoderArgs("libx264", "high", { maxK: 16000 });
    expect(a).toEqual(expect.arrayContaining(["-crf", "18", "-maxrate", "16000k"]));
    expect(encoderArgs("h264_amf", "high", { maxK: 10000 })).toContain("vbr_peak");
  });
});
