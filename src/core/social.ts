/**
 * Banners de redes sociales: icono de la plataforma + tu usuario, en fila o columna.
 * Iconos de Simple Icons (CC0). Se dibujan en canvas: vista previa y PNG de exportación iguales.
 */
import { siDiscord, siFacebook, siInstagram, siKick, siTiktok, siTwitch, siX, siYoutube } from "simple-icons";
import { fontWeight } from "./text";
import type { SocialLayer } from "./template/types";

export type PlatformId = "twitch" | "tiktok" | "youtube" | "instagram" | "kick" | "x" | "discord" | "facebook";

export interface Platform {
  id: PlatformId;
  label: string;
  /** Path SVG del icono (viewBox 0 0 24 24). */
  path: string;
  /** Color de marca (fondo en el estilo "brand"). */
  color: string;
  /** Color del icono/texto sobre el color de marca. */
  onColor: string;
}

export const PLATFORMS: Platform[] = [
  { id: "twitch", label: "Twitch", path: siTwitch.path, color: `#${siTwitch.hex}`, onColor: "#ffffff" },
  { id: "tiktok", label: "TikTok", path: siTiktok.path, color: "#000000", onColor: "#ffffff" },
  { id: "youtube", label: "YouTube", path: siYoutube.path, color: `#${siYoutube.hex}`, onColor: "#ffffff" },
  { id: "instagram", label: "Instagram", path: siInstagram.path, color: `#${siInstagram.hex}`, onColor: "#ffffff" },
  { id: "kick", label: "Kick", path: siKick.path, color: `#${siKick.hex}`, onColor: "#000000" },
  { id: "x", label: "X", path: siX.path, color: "#000000", onColor: "#ffffff" },
  { id: "discord", label: "Discord", path: siDiscord.path, color: `#${siDiscord.hex}`, onColor: "#ffffff" },
  { id: "facebook", label: "Facebook", path: siFacebook.path, color: `#${siFacebook.hex}`, onColor: "#ffffff" },
];

export const platform = (id: string) => PLATFORMS.find((p) => p.id === id);

export type SocialHandles = Partial<Record<PlatformId, string>>;

/** Elementos a mostrar: las redes elegidas que tienen usuario escrito en el brand kit. */
export function socialItems(layer: Pick<SocialLayer, "platforms">, handles: SocialHandles): { p: Platform; text: string }[] {
  return layer.platforms
    .map((id) => ({ p: platform(id), text: (handles[id as PlatformId] ?? "").trim() }))
    .filter((x): x is { p: Platform; text: string } => !!x.p && !!x.text);
}

/** Medidas de un elemento a tamaño `size`: alto de etiqueta, icono, separaciones. */
export function itemMetrics(size: number) {
  return { h: size * 1.75, icon: size * 1.15, padX: size * 0.55, gapIcon: size * 0.45, gap: size * 0.45 };
}

/**
 * Mayor tamaño de letra (≤ layer.size) con el que todos los elementos caben en la caja.
 * `measure(text, size)` mide el texto con la fuente del banner.
 */
export function fitSocial(
  items: { text: string }[],
  layer: Pick<SocialLayer, "size" | "layout">,
  box: { w: number; h: number },
  measure: (text: string, size: number) => number,
): number {
  let size = layer.size;
  for (;;) {
    const m = itemMetrics(size);
    const widths = items.map((it) => m.padX * 2 + m.icon + m.gapIcon + measure(it.text, size));
    const fits =
      layer.layout === "row"
        ? widths.reduce((a, b) => a + b, 0) + m.gap * Math.max(0, items.length - 1) <= box.w && m.h <= box.h
        : Math.max(0, ...widths) <= box.w && items.length * m.h + m.gap * Math.max(0, items.length - 1) <= box.h;
    if (fits || size <= 10) return size;
    size = Math.max(10, Math.floor(size * 0.94));
  }
}

const iconCache = new Map<string, Path2D>();
const iconPath = (d: string) => {
  let p = iconCache.get(d);
  if (!p) iconCache.set(d, (p = new Path2D(d)));
  return p;
};

export const SOCIAL_FONT = "Montserrat";

/** Dibuja el banner centrado en `box` (px del canvas). */
export function drawSocialLayer(ctx: CanvasRenderingContext2D, layer: SocialLayer, box: { x: number; y: number; w: number; h: number }, handles: SocialHandles) {
  const items = socialItems(layer, handles);
  if (!items.length) return;
  const font = (s: number) => `${fontWeight(SOCIAL_FONT, 700)} ${s}px "${SOCIAL_FONT}"`;
  const size = fitSocial(items, layer, box, (t, s) => {
    ctx.font = font(s);
    return ctx.measureText(t).width;
  });
  const m = itemMetrics(size);
  ctx.save();
  ctx.font = font(size);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const widths = items.map((it) => m.padX * 2 + m.icon + m.gapIcon + ctx.measureText(it.text).width);
  const totalW = layer.layout === "row" ? widths.reduce((a, b) => a + b, 0) + m.gap * (items.length - 1) : Math.max(...widths);
  const totalH = layer.layout === "row" ? m.h : items.length * m.h + m.gap * (items.length - 1);
  let x = box.x + (box.w - totalW) / 2;
  let y = box.y + (box.h - totalH) / 2;

  items.forEach((it, i) => {
    const w = widths[i];
    const ix = layer.layout === "row" ? x : box.x + (box.w - w) / 2;
    const brand = layer.style === "brand";
    // Etiqueta de fondo
    if (layer.style !== "plain") {
      ctx.save();
      ctx.shadowColor = "rgba(0, 0, 0, 0.35)";
      ctx.shadowBlur = size * 0.4;
      ctx.shadowOffsetY = size * 0.08;
      ctx.fillStyle = brand ? it.p.color : layer.background;
      ctx.globalAlpha = brand ? 1 : layer.opacity;
      ctx.beginPath();
      ctx.roundRect(ix, y, w, m.h, m.h / 2);
      ctx.fill();
      ctx.restore();
    }
    // Icono
    const iconColor = brand ? it.p.onColor : layer.iconColor === "brand" ? (it.p.color === "#000000" ? layer.color : it.p.color) : layer.color;
    const s = m.icon / 24;
    ctx.save();
    ctx.translate(ix + m.padX, y + (m.h - m.icon) / 2);
    ctx.scale(s, s);
    if (layer.style === "plain") {
      ctx.shadowColor = "rgba(0, 0, 0, 0.6)";
      ctx.shadowBlur = 6 / s;
    }
    ctx.fillStyle = iconColor;
    ctx.fill(iconPath(it.p.path));
    ctx.restore();
    // Texto
    if (layer.style === "plain") {
      ctx.shadowColor = "rgba(0, 0, 0, 0.6)";
      ctx.shadowBlur = size * 0.25;
      ctx.shadowOffsetY = size * 0.05;
    }
    ctx.fillStyle = brand ? it.p.onColor : layer.color;
    ctx.fillText(it.text, ix + m.padX + m.icon + m.gapIcon, y + m.h / 2 + size * 0.03);
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    if (layer.layout === "row") x += w + m.gap;
    else y += m.h + m.gap;
  });
  ctx.restore();
}
