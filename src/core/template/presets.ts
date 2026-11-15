import type { SourceCrops, Template } from "./types";

const CANVAS = { w: 1080, h: 1920 };
/** Alto normalizado de un slot cuadrado de ancho `w` en un canvas 9:16. */
const square = (w: number) => (w * CANVAS.w) / CANVAS.h;
/** Alto normalizado de un slot 16:9 de ancho `w`. */
const wide = (w: number) => (w * CANVAS.w * 9) / 16 / CANVAS.h;

const PURPLE = "#9146FF";

/** Las plantillas sin textos ni imágenes no necesitan declararlos. */
type PresetDef = Omit<Template, "texts" | "images" | "socials"> & Partial<Pick<Template, "texts" | "images" | "socials">>;

const DEFS: PresetDef[] = [
  {
    id: "split-cam-top",
    name: "Split clásico",
    description: "Cámara arriba, gameplay abajo",
    canvas: CANVAS,
    background: { type: "color", color: "#0b0b10" },
    slots: [
      { id: "cam", role: "camera", rect: { x: 0, y: 0, w: 1, h: 0.38 }, fit: "cover", style: { radius: 0 } },
      { id: "game", role: "gameplay", rect: { x: 0, y: 0.38, w: 1, h: 0.62 }, fit: "cover", style: { radius: 0 } },
    ],
  },
  {
    id: "floating-cam",
    name: "Cam flotante",
    description: "Gameplay a pantalla completa con cámara circular",
    canvas: CANVAS,
    background: { type: "color", color: "#000000" },
    slots: [
      { id: "game", role: "gameplay", rect: { x: 0, y: 0, w: 1, h: 1 }, fit: "cover", style: { radius: 0 } },
      {
        id: "cam",
        role: "camera",
        rect: { x: 0.06, y: 0.07, w: 0.36, h: square(0.36) },
        fit: "cover",
        style: { radius: 9999, border: { width: 8, color: PURPLE }, shadow: { blur: 40, opacity: 0.6 } },
      },
    ],
  },
  {
    id: "blur-center",
    name: "Fondo blur",
    description: "Gameplay 16:9 centrado sobre su propio fondo desenfocado",
    canvas: CANVAS,
    background: { type: "blur", role: "gameplay", strength: 60, dim: 0.35 },
    slots: [
      {
        id: "game",
        role: "gameplay",
        rect: { x: 0, y: (1 - wide(1)) / 2, w: 1, h: wide(1) },
        fit: "cover",
        style: { radius: 0 },
      },
      {
        id: "cam",
        role: "camera",
        rect: { x: 0.25, y: 0.1, w: 0.5, h: square(0.5) * 0.75 },
        fit: "cover",
        style: { radius: 32, border: { width: 6, color: "#ffffff" } },
      },
    ],
  },
  {
    id: "reaction",
    name: "Reacción",
    description: "Cámara protagonista, gameplay como contexto",
    canvas: CANVAS,
    background: { type: "blur", role: "camera", strength: 80, dim: 0.5 },
    slots: [
      {
        id: "cam",
        role: "camera",
        rect: { x: 0.04, y: 0.04, w: 0.92, h: 0.56 },
        fit: "cover",
        style: { radius: 40, border: { width: 6, color: PURPLE } },
      },
      {
        id: "game",
        role: "gameplay",
        rect: { x: 0.04, y: 0.62, w: 0.92, h: wide(0.92) },
        fit: "cover",
        style: { radius: 28 },
      },
    ],
  },
  {
    id: "half-half",
    name: "50 / 50",
    description: "Pantalla dividida exacta",
    canvas: CANVAS,
    background: { type: "color", color: "#0b0b10" },
    slots: [
      { id: "cam", role: "camera", rect: { x: 0, y: 0, w: 1, h: 0.5 }, fit: "cover", style: { radius: 0 } },
      { id: "game", role: "gameplay", rect: { x: 0, y: 0.5, w: 1, h: 0.5 }, fit: "cover", style: { radius: 0 } },
    ],
  },
  {
    id: "titled",
    name: "Con título",
    description: "Título arriba, gameplay 16:9 y cámara debajo",
    canvas: CANVAS,
    background: { type: "blur", role: "gameplay", strength: 90, dim: 0.55 },
    slots: [
      { id: "game", role: "gameplay", rect: { x: 0, y: 0.25, w: 1, h: wide(1) }, fit: "cover", style: { radius: 0 } },
      {
        id: "cam",
        role: "camera",
        rect: { x: 0.2, y: 0.25 + wide(1) + 0.03, w: 0.6, h: square(0.6) * 0.8 },
        fit: "cover",
        style: { radius: 36, border: { width: 6, color: PURPLE } },
      },
    ],
    texts: [
      {
        id: "title",
        text: "{title}",
        rect: { x: 0.06, y: 0.06, w: 0.88, h: 0.16 },
        font: "Montserrat",
        size: 88,
        weight: 900,
        color: "#ffffff",
        align: "center",
        uppercase: true,
        stroke: { width: 10, color: "#000000" },
        shadow: true,
      },
    ],
  },
];

export const PRESETS: Template[] = DEFS.map((d) => ({ texts: [], images: [], socials: [], ...d }));

/** Recortes por defecto: webcam típica en la esquina superior derecha, gameplay completo. */
export const DEFAULT_CROPS: SourceCrops = {
  camera: { x: 0.74, y: 0.02, w: 0.24, h: 0.3 },
  gameplay: { x: 0, y: 0, w: 1, h: 1 },
};

/**
 * Plantilla a otra resolución (p. ej. 1440×2560): escala el lienzo y todos los tamaños en píxeles
 * (esquinas, bordes, sombras, textos, subtítulos). Las posiciones son proporcionales y no cambian.
 */
export function scaleTemplate(t: Template, k: number): Template {
  if (Math.abs(k - 1) < 1e-6) return t;
  const px = (n: number) => Math.round(n * k * 100) / 100;
  const text = <L extends Template["texts"][number]>(l: L): L => ({
    ...l,
    size: px(l.size),
    stroke: l.stroke && { ...l.stroke, width: px(l.stroke.width) },
    background: l.background && { ...l.background, radius: px(l.background.radius) },
  });
  return {
    ...t,
    canvas: { w: Math.round((t.canvas.w * k) / 2) * 2, h: Math.round((t.canvas.h * k) / 2) * 2 },
    background: t.background.type === "blur" ? { ...t.background, strength: Math.min(160, px(t.background.strength)) } : t.background,
    slots: t.slots.map((s) => ({
      ...s,
      style: {
        ...s.style,
        radius: px(s.style.radius),
        border: s.style.border && { ...s.style.border, width: px(s.style.border.width) },
        shadow: s.style.shadow && { ...s.style.shadow, blur: Math.min(120, px(s.style.shadow.blur)) },
      },
    })),
    images: t.images.map((i) => ({ ...i, radius: px(i.radius) })),
    socials: t.socials.map((x) => ({ ...x, size: px(x.size) })),
    texts: t.texts.map(text),
    captions: t.captions && { ...t.captions, layer: text(t.captions.layer) },
  };
}
