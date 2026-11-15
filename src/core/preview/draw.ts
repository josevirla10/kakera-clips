/**
 * Traductor Template → canvas 2D para la vista previa en vivo.
 * Dibuja en coordenadas del canvas de salida (1080×1920) y escala con setTransform.
 */
import {
  BLUR_DOWNSCALE,
  blurRadiusSmall,
  containDest,
  coverSource,
  effectiveRadius,
  rectPx,
  shadowOffsetY,
  shadowPad,
  slotPx,
  sourcePx,
} from "../geometry";
import type { AssetSpec } from "../render/ffmpeg";
import type { SourceCrops, SourceRole, Template, VideoInfo } from "../template/types";
import { drawCaption, drawTextLayer, loadTextFont, type TextVars } from "../text";
import { DEFAULT_CAPTIONS, groupCues, stateAt, type Word } from "../captions";
import { drawImageLayer, ensureImage, getImage } from "../images";
import { zoomRect } from "../segments";
import { drawSocialLayer } from "../social";

let blurCanvas: HTMLCanvasElement | null = null;

/** Colores del relleno de ejemplo (sin video): vienen del tema de la interfaz, no de la plantilla. */
export interface PlaceholderPalette {
  /** Fondo del 9:16 vacío */
  frame: string;
  bg: string;
  camera: string;
  gameplay: string;
  text: string;
}
let palette: PlaceholderPalette = { frame: "#0e0e15", bg: "#1b1b26", camera: "#c084fc", gameplay: "#34d399", text: "#ececf3" };
export const setPlaceholderPalette = (p: PlaceholderPalette) => (palette = p);
export const getPlaceholderPalette = () => palette;

/** Dibuja un slot vacío: color del rol translúcido, borde y nombre del rol. */
export function drawPlaceholderSlot(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, r: number,
  role: "camera" | "gameplay", label?: string,
) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = palette.bg;
  ctx.fill();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = palette[role];
  ctx.fill();
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 4;
  ctx.strokeStyle = palette[role];
  ctx.stroke();
  if (label) {
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = palette.text;
    ctx.font = `600 ${Math.max(28, Math.min(64, h * 0.12))}px "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x + w / 2, y + h / 2);
  }
  ctx.restore();
}

export function drawFrame(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  info: VideoInfo,
  t: Template,
  crops: SourceCrops,
  vars: TextVars = {},
  /** Zoom de énfasis activo: acercamiento `z` sobre los slots de ese rol. */
  zoom?: { role: SourceRole; z: number },
) {
  const W = t.canvas.w;
  const H = t.canvas.h;
  const scale = ctx.canvas.width / W;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.imageSmoothingQuality = "high";
  const ready = video.readyState >= 2;
  const bg = t.background;

  // Fondo
  if (bg.type === "color" || !ready) {
    ctx.fillStyle = bg.type === "color" ? bg.color : "#000";
    ctx.fillRect(0, 0, W, H);
  } else {
    const sw = Math.round(W / BLUR_DOWNSCALE);
    const sh = Math.round(H / BLUR_DOWNSCALE);
    blurCanvas ??= document.createElement("canvas");
    blurCanvas.width = sw;
    blurCanvas.height = sh;
    const b = blurCanvas.getContext("2d")!;
    const src = coverSource(sourcePx(crops[bg.role], info.width, info.height), sw, sh);
    // boxblur r×2 pasadas ≈ gaussiana con sigma ≈ 0.82·r
    b.filter = `blur(${blurRadiusSmall(bg.strength) * 0.82}px)`;
    b.drawImage(video, src.x, src.y, src.w, src.h, 0, 0, sw, sh);
    ctx.drawImage(blurCanvas, 0, 0, W, H);
    ctx.fillStyle = `rgba(0,0,0,${bg.dim})`;
    ctx.fillRect(0, 0, W, H);
  }

  // Slots
  for (const slot of t.slots) {
    const px = slotPx(t, slot);
    const r = effectiveRadius(slot.style.radius, px.w, px.h);
    const base = sourcePx(crops[slot.role], info.width, info.height);
    const src = zoom && zoom.role === slot.role && zoom.z > 1.0001 ? zoomRect(base, zoom.z) : base;
    if (slot.style.shadow && slot.style.shadow.blur > 0) drawSlotShadow(ctx, px.x, px.y, px.w, px.h, r, slot.style.shadow);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(px.x, px.y, px.w, px.h, r);
    ctx.clip();
    if (!ready) {
      drawPlaceholderSlot(ctx, px.x, px.y, px.w, px.h, r, slot.role);
    } else if (slot.fit === "cover") {
      const s = coverSource(src, px.w, px.h);
      ctx.drawImage(video, s.x, s.y, s.w, s.h, px.x, px.y, px.w, px.h);
    } else {
      ctx.fillStyle = "#000";
      ctx.fillRect(px.x, px.y, px.w, px.h);
      const d = containDest(src, px);
      ctx.drawImage(video, src.x, src.y, src.w, src.h, d.x, d.y, d.w, d.h);
    }
    ctx.restore();

    const border = slot.style.border;
    if (border && border.width > 0) strokeBorder(ctx, px.x, px.y, px.w, px.h, r, border.width, border.color);
  }

  // Imágenes (logos) y textos encima de todo
  for (const layer of t.images) drawImageLayer(ctx, layer, rectPx(t, layer.rect), getImage(layer.asset));
  for (const layer of t.socials) drawSocialLayer(ctx, layer, rectPx(t, layer.rect), vars.socials ?? {});
  for (const layer of t.texts) drawTextLayer(ctx, layer, rectPx(t, layer.rect), vars);
}

/**
 * Sombra de un slot: se dibuja un rectángulo fuera del lienzo y solo su sombra cae en (x, y).
 * Así el mismo dibujo sirve para la vista previa y para el PNG de exportación.
 */
function drawSlotShadow(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, r: number,
  shadow: { blur: number; opacity: number },
) {
  const FAR = 100000;
  ctx.save();
  ctx.shadowColor = `rgba(0, 0, 0, ${shadow.opacity})`;
  ctx.shadowBlur = shadow.blur;
  ctx.shadowOffsetX = FAR;
  ctx.shadowOffsetY = shadowOffsetY(shadow.blur);
  ctx.fillStyle = "#000";
  ctx.beginPath();
  ctx.roundRect(x - FAR, y, w, h, r);
  ctx.fill();
  ctx.restore();
}

function strokeBorder(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  r: number, bw: number, color: string,
) {
  // Borde interior: el trazo queda dentro del slot (igual que el PNG de export).
  const half = bw / 2;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = bw;
  ctx.beginPath();
  ctx.roundRect(x + half, y + half, w - bw, h - bw, Math.max(0, r - half));
  ctx.stroke();
  ctx.restore();
}

/** Genera el PNG de un asset (máscara, borde o texto) para FFmpeg. */
export async function renderAssetPng(spec: AssetSpec, vars: TextVars = {}): Promise<Uint8Array> {
  const c = document.createElement("canvas");
  c.width = spec.w;
  c.height = spec.h;
  const ctx = c.getContext("2d")!;
  if (spec.kind === "shadow" && spec.shadow) {
    const p = shadowPad(spec.shadow.blur);
    drawSlotShadow(ctx, p, p, spec.w - 2 * p, spec.h - 2 * p, spec.radius, spec.shadow);
  } else if (spec.kind === "social" && spec.social) {
    await document.fonts.load(`700 ${spec.social.size}px "Montserrat"`).catch(() => {});
    drawSocialLayer(ctx, spec.social, { x: 0, y: 0, w: spec.w, h: spec.h }, vars.socials ?? {});
  } else if (spec.kind === "image" && spec.image) {
    drawImageLayer(ctx, spec.image, { x: 0, y: 0, w: spec.w, h: spec.h }, await ensureImage(spec.image.asset));
  } else if (spec.kind === "text" && spec.text) {
    await loadTextFont(spec.text);
    drawTextLayer(ctx, spec.text, { x: 0, y: 0, w: spec.w, h: spec.h }, vars);
  } else if (spec.kind === "mask") {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, spec.w, spec.h);
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.roundRect(0, 0, spec.w, spec.h, spec.radius);
    ctx.fill();
  } else {
    strokeBorder(ctx, 0, 0, spec.w, spec.h, spec.radius, spec.borderWidth ?? 0, spec.color ?? "#fff");
  }
  const blob = await new Promise<Blob>((res, rej) =>
    c.toBlob((b) => (b ? res(b) : rej(new Error("toBlob falló"))), "image/png"),
  );
  return new Uint8Array(await blob.arrayBuffer());
}

/** Subtítulos en el instante `time` (segundos absolutos del video), con el estilo de la plantilla. */
export function drawCaptionsAt(ctx: CanvasRenderingContext2D, t: Template, words: Word[], time: number) {
  if (!words.length) return;
  const cfg = t.captions ?? DEFAULT_CAPTIONS;
  const cues = groupCues(words, cfg);
  const st = stateAt(words, cues, time, cfg.mode);
  if (!st) return;
  const cue = cues[st.cue];
  const tokens = words.slice(cue.from, cue.to).map((w) => w.text);
  drawCaption(ctx, cfg.layer, rectPx(t, cfg.layer.rect), tokens, st.word < 0 ? -1 : st.word - cue.from, cfg.highlight);
}

/** PNG de un estado de subtítulo (o transparente si `tokens` está vacío) para la exportación. */
export async function renderCaptionPng(t: Template, w: number, h: number, tokens: string[], active: number): Promise<Uint8Array> {
  const cfg = t.captions ?? DEFAULT_CAPTIONS;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  if (tokens.length) {
    await loadTextFont(cfg.layer);
    drawCaption(ctx, cfg.layer, { x: 0, y: 0, w, h }, tokens, active, cfg.highlight);
  }
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("toBlob falló"))), "image/png"));
  return new Uint8Array(await blob.arrayBuffer());
}
