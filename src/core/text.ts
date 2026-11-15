/**
 * Texto sobre el clip: ajuste en líneas, auto-reducción y dibujo en canvas.
 * La vista previa y el PNG que superpone FFmpeg usan exactamente este código.
 */
import type { TextLayer } from "./template/types";

/** Fuentes incluidas en la app (@fontsource) y sus grosores disponibles. */
export const FONTS: { family: string; weights: number[] }[] = [
  { family: "Montserrat", weights: [400, 700, 900] },
  { family: "Poppins", weights: [400, 700, 900] },
  { family: "Bebas Neue", weights: [400] },
  { family: "Anton", weights: [400] },
  { family: "Luckiest Guy", weights: [400] },
];

export const fontWeight = (family: string, wanted: number) => {
  const ws = FONTS.find((f) => f.family === family)?.weights ?? [400, 700, 900];
  // En empate gana el más grueso (los títulos se leen mejor)
  return ws.reduce((best, w) => (Math.abs(w - wanted) <= Math.abs(best - wanted) ? w : best), ws[0]);
};

export interface TextVars {
  /** Título de cada clip. */
  title?: string;
  /** @usuario del brand kit. */
  handle?: string;
  /** Usuarios por red social (banners de redes). */
  socials?: Partial<Record<string, string>>;
}
/** Variables que conoce la app (las demás se dejan tal cual). */
export type TextVarName = "title" | "handle";
export const TEXT_VARS: TextVarName[] = ["title", "handle"];

/** Reemplaza {title} etc.; las variables conocidas vacías desaparecen. */
export function resolveText(layer: Pick<TextLayer, "text" | "uppercase">, vars: TextVars): string {
  const s = layer.text
    .replace(/\{(\w+)\}/g, (m, k: string) => (TEXT_VARS.includes(k as TextVarName) ? (vars[k as TextVarName] ?? "") : m))
    .trim();
  return layer.uppercase ? s.toLocaleUpperCase() : s;
}

type Measure = (s: string) => number;

/** Reparte el texto en líneas que no superan `maxWidth` (palabras largas se cortan por letras). */
export function wrapLines(text: string, maxWidth: number, measure: Measure): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) {
      out.push("");
      continue;
    }
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) out.push(line);
      // Palabra más ancha que la caja: cortar por caracteres
      if (measure(word) > maxWidth) {
        let chunk = "";
        for (const ch of [...word]) {
          if (chunk && measure(chunk + ch) > maxWidth) {
            out.push(chunk);
            chunk = ch;
          } else chunk += ch;
        }
        line = chunk;
      } else line = word;
    }
    out.push(line);
  }
  return out;
}

export const LINE_HEIGHT = 1.15;
const MIN_SIZE = 12;

/** Espacio interior que ocupan el contorno y la etiqueta de fondo. */
export function textPadding(layer: TextLayer, size: number) {
  const stroke = layer.stroke?.width ?? 0;
  const bg = layer.background ? { x: size * 0.35, y: size * 0.15 } : { x: 0, y: 0 };
  return { x: stroke + bg.x, y: stroke + bg.y };
}

/**
 * Mayor tamaño (≤ layer.size) con el que el texto cabe en la caja.
 * `measureAt(size)` devuelve una función de medida para ese tamaño.
 */
export function fitText(
  text: string,
  layer: TextLayer,
  box: { w: number; h: number },
  measureAt: (size: number) => Measure,
): { size: number; lines: string[] } {
  let size = layer.size;
  for (;;) {
    const pad = textPadding(layer, size);
    const measure = measureAt(size);
    const lines = wrapLines(text, Math.max(1, box.w - pad.x * 2), measure);
    const fitsH = lines.length * size * LINE_HEIGHT <= box.h - pad.y * 2;
    const fitsW = lines.every((l) => measure(l) <= box.w - pad.x * 2 + 0.5);
    if ((fitsH && fitsW) || size <= MIN_SIZE) return { size, lines };
    size = Math.max(MIN_SIZE, Math.floor(size * 0.94));
  }
}

const cssFont = (layer: TextLayer, size: number) => `${fontWeight(layer.font, layer.weight)} ${size}px "${layer.font}"`;

/** Asegura que la fuente esté cargada antes de dibujar (importante para el PNG de exportación). */
export async function loadTextFont(layer: TextLayer) {
  try {
    await document.fonts.load(cssFont(layer, layer.size));
  } catch {
    /* si falla se usa la fuente de respaldo */
  }
}

function hexToRgba(hex: string, alpha: number) {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Dibuja la capa dentro de `box` (px del canvas de salida). */
export function drawTextLayer(ctx: CanvasRenderingContext2D, layer: TextLayer, box: { x: number; y: number; w: number; h: number }, vars: TextVars) {
  const text = resolveText(layer, vars);
  if (!text) return;
  const { size, lines } = fitText(text, layer, box, (s) => {
    ctx.font = cssFont(layer, s);
    return (str: string) => ctx.measureText(str).width;
  });
  ctx.save();
  ctx.font = cssFont(layer, size);
  ctx.textBaseline = "middle";
  ctx.textAlign = layer.align;
  const pad = textPadding(layer, size);
  const lh = size * LINE_HEIGHT;
  const blockH = lines.length * lh;
  const top = box.y + (box.h - blockH) / 2;
  const x = layer.align === "left" ? box.x + pad.x : layer.align === "right" ? box.x + box.w - pad.x : box.x + box.w / 2;

  if (layer.background && layer.background.opacity > 0) {
    const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const bw = maxW + (pad.x - (layer.stroke?.width ?? 0)) * 2 + (layer.stroke?.width ?? 0) * 2;
    const bx = layer.align === "left" ? box.x : layer.align === "right" ? box.x + box.w - bw : box.x + (box.w - bw) / 2;
    const bh = blockH + (pad.y - (layer.stroke?.width ?? 0)) * 2;
    ctx.fillStyle = hexToRgba(layer.background.color, layer.background.opacity);
    ctx.beginPath();
    ctx.roundRect(bx, top - (bh - blockH) / 2, bw, bh, Math.min(layer.background.radius, bh / 2));
    ctx.fill();
  }

  const shadow = () => {
    ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
    ctx.shadowBlur = size * 0.12;
    ctx.shadowOffsetY = size * 0.05;
  };
  const noShadow = () => {
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
  };

  lines.forEach((line, i) => {
    const y = top + lh * (i + 0.5);
    if (layer.stroke && layer.stroke.width > 0) {
      if (layer.shadow) shadow();
      ctx.lineJoin = "round";
      ctx.miterLimit = 2;
      ctx.lineWidth = layer.stroke.width * 2; // la mitad interior la tapa el relleno
      ctx.strokeStyle = layer.stroke.color;
      ctx.strokeText(line, x, y);
      noShadow();
    } else if (layer.shadow) shadow();
    ctx.fillStyle = layer.color;
    ctx.fillText(line, x, y);
    noShadow();
  });
  ctx.restore();
}

/**
 * Subtítulo con una palabra resaltada (karaoke). `active` = índice de la palabra resaltada o -1.
 * Usa el mismo ajuste en líneas y auto-reducción que los textos.
 */
export function drawCaption(
  ctx: CanvasRenderingContext2D,
  layer: TextLayer,
  box: { x: number; y: number; w: number; h: number },
  tokens: string[],
  active: number,
  highlight: string,
) {
  const words = tokens.map((t) => (layer.uppercase ? t.toLocaleUpperCase() : t));
  const text = words.join(" ");
  if (!text.trim()) return;
  const { size, lines } = fitText(text, layer, box, (s) => {
    ctx.font = cssFont(layer, s);
    return (str: string) => ctx.measureText(str).width;
  });
  ctx.save();
  ctx.font = cssFont(layer, size);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const pad = textPadding(layer, size);
  const lh = size * LINE_HEIGHT;
  const blockH = lines.length * lh;
  const top = box.y + (box.h - blockH) / 2;
  const space = ctx.measureText(" ").width;

  // Repartir cada trozo de línea a su palabra original (también si una palabra se cortó por letras)
  let ptr = 0;
  let consumed = 0;
  const pieces = lines.map((line) =>
    line.split(" ").filter(Boolean).map((piece) => {
      const owner = ptr;
      consumed += piece.length;
      if (consumed >= (words[ptr]?.length ?? 0)) {
        ptr++;
        consumed = 0;
      }
      return { piece, owner, w: ctx.measureText(piece).width };
    }),
  );

  const lineWidth = (ps: { w: number }[]) => ps.reduce((n, p) => n + p.w, 0) + space * Math.max(0, ps.length - 1);
  const startX = (ps: { w: number }[]) => {
    const w = lineWidth(ps);
    return layer.align === "left" ? box.x + pad.x : layer.align === "right" ? box.x + box.w - pad.x - w : box.x + (box.w - w) / 2;
  };

  if (layer.background && layer.background.opacity > 0) {
    const maxW = Math.max(...pieces.map(lineWidth));
    const bw = maxW + pad.x * 2;
    const bh = blockH + (pad.y - (layer.stroke?.width ?? 0)) * 2;
    const bx = layer.align === "left" ? box.x : layer.align === "right" ? box.x + box.w - bw : box.x + (box.w - bw) / 2;
    ctx.fillStyle = hexToRgba(layer.background.color, layer.background.opacity);
    ctx.beginPath();
    ctx.roundRect(bx, top - (bh - blockH) / 2, bw, bh, Math.min(layer.background.radius, bh / 2));
    ctx.fill();
  }

  pieces.forEach((ps, li) => {
    const y = top + lh * (li + 0.5);
    // Contorno de toda la línea primero (con sombra), luego el relleno de cada palabra
    if (layer.stroke && layer.stroke.width > 0) {
      if (layer.shadow) {
        ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
        ctx.shadowBlur = size * 0.12;
        ctx.shadowOffsetY = size * 0.05;
      }
      ctx.lineJoin = "round";
      ctx.miterLimit = 2;
      ctx.lineWidth = layer.stroke.width * 2;
      ctx.strokeStyle = layer.stroke.color;
      let x = startX(ps);
      for (const p of ps) {
        ctx.strokeText(p.piece, x, y);
        x += p.w + space;
      }
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    } else if (layer.shadow) {
      ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
      ctx.shadowBlur = size * 0.12;
      ctx.shadowOffsetY = size * 0.05;
    }
    let x = startX(ps);
    for (const p of ps) {
      ctx.fillStyle = p.owner === active ? highlight : layer.color;
      ctx.fillText(p.piece, x, y);
      x += p.w + space;
    }
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
  });
  ctx.restore();
}
