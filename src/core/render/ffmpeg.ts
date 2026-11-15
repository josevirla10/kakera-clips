/**
 * Traductor Template → argumentos de FFmpeg (filter_complex).
 * Usa exactamente la misma geometría que la vista previa (core/geometry).
 */
import {
  BLUR_DOWNSCALE,
  blurRadiusSmall,
  effectiveRadius,
  rectPx,
  shadowPad,
  slotPx,
  sourcePx,
} from "../geometry";
import type { ImageLayer, SocialLayer, SourceCrops, Template, TextLayer, VideoInfo } from "../template/types";
import type { Bitrate } from "./presets";
import { zoomExpr, type Zoom } from "../segments";

/** Imagen auxiliar que el frontend genera (máscara de esquinas o borde) para un slot. */
export interface AssetSpec {
  key: string;
  kind: "mask" | "border" | "text" | "image" | "shadow" | "social";
  w: number;
  h: number;
  radius: number;
  borderWidth?: number;
  color?: string;
  /** Solo para kind "text": la capa a dibujar (con las variables del clip). */
  text?: TextLayer;
  /** Solo para kind "image". */
  image?: ImageLayer;
  /** Solo para kind "social". */
  social?: SocialLayer;
  /** Solo para kind "shadow". */
  shadow?: { blur: number; opacity: number };
}

export function requiredAssets(t: Template): AssetSpec[] {
  const out: AssetSpec[] = [];
  for (const slot of t.slots) {
    const px = slotPx(t, slot);
    const radius = effectiveRadius(slot.style.radius, px.w, px.h);
    const sh = slot.style.shadow;
    if (sh && sh.blur > 0) {
      const p = shadowPad(sh.blur);
      out.push({ key: `${slot.id}-shadow`, kind: "shadow", w: px.w + 2 * p, h: px.h + 2 * p, radius, shadow: sh });
    }
    if (radius > 0) out.push({ key: `${slot.id}-mask`, kind: "mask", w: px.w, h: px.h, radius });
    const b = slot.style.border;
    if (b && b.width > 0)
      out.push({
        key: `${slot.id}-border`,
        kind: "border",
        w: px.w,
        h: px.h,
        radius,
        borderWidth: b.width,
        color: b.color,
      });
  }
  for (const layer of t.images) {
    const px = rectPx(t, layer.rect);
    out.push({ key: `${layer.id}-img`, kind: "image", w: px.w, h: px.h, radius: 0, image: layer });
  }
  for (const layer of t.socials) {
    const px = rectPx(t, layer.rect);
    out.push({ key: `${layer.id}-social`, kind: "social", w: px.w, h: px.h, radius: 0, social: layer });
  }
  for (const layer of t.texts) {
    const px = rectPx(t, layer.rect);
    out.push({ key: `${layer.id}-text`, kind: "text", w: px.w, h: px.h, radius: 0, text: layer });
  }
  return out;
}

export type Encoder = "h264_nvenc" | "h264_amf" | "h264_qsv" | "libx264";

export interface RenderJob {
  template: Template;
  crops: SourceCrops;
  video: VideoInfo;
  input: string;
  output: string;
  start: number;
  end: number;
  fps: number;
  encoder: Encoder;
  quality?: Quality;
  /** kbps */
  audioBitrate?: number;
  /** Bitrate fijo o tope (según el preset). */
  bitrate?: Bitrate;
  /** Tamaño final si difiere del canvas (p. ej. 720×1280). */
  outSize?: { w: number; h: number };
  /** Zoom de énfasis animado sobre los slots de un rol (desde el inicio del tramo). */
  zoom?: Zoom;
  /** Sin audio (tramos que luego se unen y reciben el audio del original). */
  noAudio?: boolean;
  /** Subtítulos: lista ffconcat de PNG con duraciones y su posición en el canvas. */
  captions?: { list: string; x: number; y: number };
  /** Rutas de los PNG auxiliares, por `AssetSpec.key`. */
  assets: Record<string, string>;
}

const hex = (c: string) => "0x" + c.replace("#", "").slice(0, 6);
const t3 = (n: number) => n.toFixed(3);

export type Quality = "high" | "balanced" | "small";

/** Parámetro de calidad por encoder: menor = mejor calidad / archivo más grande. */
const QUALITY_LEVEL: Record<Quality, number> = { high: 18, balanced: 21, small: 25 };

export function encoderArgs(enc: Encoder, quality: Quality = "balanced", bitrate: Bitrate = {}): string[] {
  const q = QUALITY_LEVEL[quality];
  const k = (n: number) => `${Math.round(n)}k`;
  // Modo tamaño objetivo: bitrate medio fijo con picos acotados
  if (bitrate.targetK) {
    const b = bitrate.targetK;
    const peak = ["-maxrate", k(b * 1.3), "-bufsize", k(b * 2)];
    switch (enc) {
      case "h264_nvenc": return ["-c:v", "h264_nvenc", "-preset", "p5", "-rc", "vbr", "-b:v", k(b), ...peak];
      case "h264_amf": return ["-c:v", "h264_amf", "-quality", "quality", "-rc", "vbr_peak", "-b:v", k(b), "-maxrate", k(b * 1.3)];
      case "h264_qsv": return ["-c:v", "h264_qsv", "-b:v", k(b), "-maxrate", k(b * 1.3)];
      default: return ["-c:v", "libx264", "-preset", "medium", "-b:v", k(b), ...peak];
    }
  }
  // Calidad constante, opcionalmente con tope de bitrate
  const cap = bitrate.maxK ? ["-maxrate", k(bitrate.maxK), "-bufsize", k(bitrate.maxK * 2)] : [];
  switch (enc) {
    case "h264_nvenc":
      return ["-c:v", "h264_nvenc", "-preset", "p5", "-rc", "vbr", "-cq", String(q + 1), "-b:v", "0", ...cap];
    case "h264_amf":
      // CQP no admite tope: con tope se usa VBR con pico
      return bitrate.maxK
        ? ["-c:v", "h264_amf", "-quality", "quality", "-rc", "vbr_peak", "-b:v", k(bitrate.maxK * 0.7), "-maxrate", k(bitrate.maxK)]
        : ["-c:v", "h264_amf", "-quality", "quality", "-rc", "cqp", "-qp_i", String(q), "-qp_p", String(q + 2)];
    case "h264_qsv":
      return bitrate.maxK
        ? ["-c:v", "h264_qsv", "-b:v", k(bitrate.maxK * 0.7), "-maxrate", k(bitrate.maxK)]
        : ["-c:v", "h264_qsv", "-global_quality", String(q + 1)];
    default:
      return ["-c:v", "libx264", "-preset", "medium", "-crf", String(q), ...cap];
  }
}

export function buildFilterGraph(
  t: Template,
  crops: SourceCrops,
  video: VideoInfo,
  fps: number,
  assetInput: (key: string) => number | undefined,
  outSize?: { w: number; h: number },
  captions?: { input: number; x: number; y: number },
  zoom?: Zoom,
): string {
  const W = t.canvas.w;
  const H = t.canvas.h;
  const f: string[] = [];
  const bg = t.background;
  const branches = t.slots.map((_, i) => `[s${i}]`);
  if (bg.type === "blur") branches.push("[sbg]");
  f.push(`[0:v]setpts=PTS-STARTPTS,split=${branches.length}${branches.join("")}`);

  if (bg.type === "blur") {
    const src = sourcePx(crops[bg.role], video.width, video.height);
    const sw = Math.round(W / BLUR_DOWNSCALE);
    const sh = Math.round(H / BLUR_DOWNSCALE);
    const r = Math.min(blurRadiusSmall(bg.strength), Math.floor(Math.min(sw, sh) / 2) - 1);
    f.push(
      `[sbg]crop=${src.w}:${src.h}:${src.x}:${src.y},` +
        `scale=${sw}:${sh}:force_original_aspect_ratio=increase,crop=${sw}:${sh},` +
        `boxblur=${r}:2,scale=${W}:${H},setsar=1,` +
        `drawbox=c=black@${t3(bg.dim)}:t=fill,format=yuv420p[bg]`,
    );
  } else {
    f.push(`color=c=${hex(bg.color)}:s=${W}x${H}:r=${fps},format=yuv420p[bg]`);
  }

  let last = "[bg]";
  t.slots.forEach((slot, i) => {
    const px = slotPx(t, slot);
    const src = sourcePx(crops[slot.role], video.width, video.height);
    let chain = `[s${i}]crop=${src.w}:${src.h}:${src.x}:${src.y},`;
    // Zoom de énfasis: misma curva que la vista previa (zoompan con `it` = segundos del tramo)
    if (zoom && zoom.role === slot.role && zoom.factor > 1) {
      chain +=
        `fps=${fps},zoompan=z='${zoomExpr(zoom.factor)}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'` +
        `:d=1:s=${src.w}x${src.h}:fps=${fps},`;
    }
    if (slot.fit === "cover") {
      chain += `scale=${px.w}:${px.h}:force_original_aspect_ratio=increase,crop=${px.w}:${px.h}`;
    } else {
      chain +=
        `scale=${px.w}:${px.h}:force_original_aspect_ratio=decrease:force_divisible_by=2,` +
        `pad=${px.w}:${px.h}:(ow-iw)/2:(oh-ih)/2:color=black`;
    }
    chain += `,setsar=1,format=yuva420p`;

    const maskIdx = assetInput(`${slot.id}-mask`);
    if (maskIdx !== undefined) {
      f.push(`${chain}[v${i}]`);
      f.push(`[${maskIdx}:v]format=gray,scale=${px.w}:${px.h}[m${i}]`);
      f.push(`[v${i}][m${i}]alphamerge[va${i}]`);
    } else {
      f.push(`${chain}[va${i}]`);
    }
    const shadowIdx = assetInput(`${slot.id}-shadow`);
    if (shadowIdx !== undefined && slot.style.shadow) {
      const p = shadowPad(slot.style.shadow.blur);
      f.push(`[${shadowIdx}:v]format=rgba[sh${i}]`);
      f.push(`${last}[sh${i}]overlay=${px.x - p}:${px.y - p}:format=auto[cs${i}]`);
      last = `[cs${i}]`;
    }
    f.push(`${last}[va${i}]overlay=${px.x}:${px.y}:format=auto[c${i}]`);
    last = `[c${i}]`;

    const borderIdx = assetInput(`${slot.id}-border`);
    if (borderIdx !== undefined) {
      f.push(`[${borderIdx}:v]format=rgba[b${i}]`);
      f.push(`${last}[b${i}]overlay=${px.x}:${px.y}:format=auto[cb${i}]`);
      last = `[cb${i}]`;
    }
  });

  // Imágenes, redes y textos: PNG generados con el mismo código que la vista previa
  t.images.forEach((layer, i) => {
    const idx = assetInput(`${layer.id}-img`);
    if (idx === undefined) return;
    const px = rectPx(t, layer.rect);
    f.push(`[${idx}:v]format=rgba[im${i}]`);
    f.push(`${last}[im${i}]overlay=${px.x}:${px.y}:format=auto[ci${i}]`);
    last = `[ci${i}]`;
  });
  t.socials.forEach((layer, i) => {
    const idx = assetInput(`${layer.id}-social`);
    if (idx === undefined) return;
    const px = rectPx(t, layer.rect);
    f.push(`[${idx}:v]format=rgba[so${i}]`);
    f.push(`${last}[so${i}]overlay=${px.x}:${px.y}:format=auto[cso${i}]`);
    last = `[cso${i}]`;
  });
  t.texts.forEach((layer, i) => {
    const idx = assetInput(`${layer.id}-text`);
    if (idx === undefined) return;
    const px = rectPx(t, layer.rect);
    f.push(`[${idx}:v]format=rgba[tx${i}]`);
    f.push(`${last}[tx${i}]overlay=${px.x}:${px.y}:format=auto[ct${i}]`);
    last = `[ct${i}]`;
  });

  // Subtítulos encima de todo (secuencia de PNG con sus tiempos)
  if (captions) {
    f.push(`[${captions.input}:v]format=rgba[cap]`);
    f.push(`${last}[cap]overlay=${captions.x}:${captions.y}:format=auto:eof_action=pass[ccap]`);
    last = "[ccap]";
  }

  const scale = outSize && (outSize.w !== W || outSize.h !== H) ? `scale=${outSize.w}:${outSize.h}:flags=lanczos,` : "";
  f.push(`${last}${scale}fps=${fps},format=yuv420p[vout]`);
  return f.join(";\n");
}

export function buildRenderArgs(job: RenderJob): string[] {
  const duration = Math.max(0.1, job.end - job.start);
  const args = ["-ss", t3(job.start), "-t", t3(duration), "-i", job.input];

  const specs = requiredAssets(job.template);
  const indexOf: Record<string, number> = {};
  specs.forEach((s, i) => {
    const path = job.assets[s.key];
    if (!path) throw new Error(`Falta el asset ${s.key}`);
    indexOf[s.key] = i + 1;
    args.push("-loop", "1", "-framerate", String(job.fps), "-i", path);
  });

  let captions: { input: number; x: number; y: number } | undefined;
  if (job.captions) {
    args.push("-f", "concat", "-safe", "0", "-i", job.captions.list);
    captions = { input: specs.length + 1, x: job.captions.x, y: job.captions.y };
  }
  const graph = buildFilterGraph(job.template, job.crops, job.video, job.fps, (k) => indexOf[k], job.outSize, captions, job.zoom);
  args.push("-filter_complex", graph, "-map", "[vout]");
  if (job.noAudio) args.push("-an");
  else if (job.video.hasAudio) args.push("-map", "0:a:0?", "-c:a", "aac", "-b:a", `${job.audioBitrate ?? 192}k`);
  args.push(
    ...encoderArgs(job.encoder, job.quality, job.bitrate),
    "-pix_fmt", "yuv420p",
    "-r", String(job.fps),
    "-t", t3(duration),
    "-movflags", "+faststart",
    job.output,
  );
  return args;
}
