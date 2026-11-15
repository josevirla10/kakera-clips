import { z } from "zod";

/** Rectángulo normalizado (0–1) relativo al contenedor (canvas de salida o video de origen). */
export const NormRect = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().gt(0).max(1),
  h: z.number().gt(0).max(1),
});
export type NormRect = z.infer<typeof NormRect>;

/** Qué parte del video original alimenta un slot. */
export const SourceRole = z.enum(["camera", "gameplay"]);
export type SourceRole = z.infer<typeof SourceRole>;

export const SlotStyle = z.object({
  /** Radio de esquinas en px del canvas de salida. Se limita a min(w,h)/2 (círculo). */
  radius: z.number().min(0).default(0),
  border: z
    .object({ width: z.number().min(0), color: z.string() })
    .optional(),
  /** Sombra difusa bajo el espacio (desenfoque en px del canvas). */
  shadow: z.object({ blur: z.number().min(0).max(120), opacity: z.number().min(0).max(1) }).optional(),
});
export type SlotStyle = z.infer<typeof SlotStyle>;

export const Slot = z.object({
  id: z.string(),
  role: SourceRole,
  rect: NormRect,
  fit: z.enum(["cover", "contain"]).default("cover"),
  style: SlotStyle.default({ radius: 0 }),
});
export type Slot = z.infer<typeof Slot>;

export const Background = z.discriminatedUnion("type", [
  z.object({ type: z.literal("color"), color: z.string() }),
  z.object({
    type: z.literal("blur"),
    role: SourceRole,
    /** Intensidad del desenfoque en px del canvas de salida. */
    strength: z.number().min(8).max(160),
    /** Oscurecido 0–1 para que los slots destaquen. */
    dim: z.number().min(0).max(1).default(0.25),
  }),
]);
export type Background = z.infer<typeof Background>;

/** Capa de texto: caja (x, y, w, h) donde el texto se ajusta en líneas y se centra en vertical. */
export const TextLayer = z.object({
  id: z.string(),
  /** Admite variables: {title} = título del clip. */
  text: z.string().max(500),
  rect: NormRect,
  font: z.string().default("Montserrat"),
  /** Tamaño en px del canvas de salida (se reduce solo si el texto no cabe en la caja). */
  size: z.number().min(8).max(400).default(72),
  weight: z.number().int().min(100).max(900).default(900),
  color: z.string().default("#ffffff"),
  align: z.enum(["left", "center", "right"]).default("center"),
  uppercase: z.boolean().default(false),
  stroke: z.object({ width: z.number().min(0).max(40), color: z.string() }).optional(),
  /** Etiqueta detrás del texto (ajustada al texto). */
  background: z.object({ color: z.string(), opacity: z.number().min(0).max(1), radius: z.number().min(0) }).optional(),
  shadow: z.boolean().default(true),
});
export type TextLayer = z.infer<typeof TextLayer>;

/** Capa de imagen (logo / marca de agua). `asset` = archivo en la carpeta de imágenes de la app. */
export const ImageLayer = z.object({
  id: z.string(),
  asset: z.string().regex(/^[a-f0-9]+\.png$/),
  rect: NormRect,
  opacity: z.number().min(0).max(1).default(1),
  radius: z.number().min(0).default(0),
  fit: z.enum(["contain", "cover"]).default("contain"),
});
export type ImageLayer = z.infer<typeof ImageLayer>;

/** Banner de redes sociales: icono + usuario (del brand kit) de cada red elegida. */
export const SocialLayer = z.object({
  id: z.string(),
  platforms: z.array(z.string()).min(1),
  rect: NormRect,
  layout: z.enum(["row", "column"]).default("column"),
  /** pill = etiqueta del color elegido · brand = color de cada marca · plain = sin fondo */
  style: z.enum(["pill", "brand", "plain"]).default("pill"),
  size: z.number().min(10).max(200).default(44),
  color: z.string().default("#ffffff"),
  background: z.string().default("#000000"),
  opacity: z.number().min(0).max(1).default(0.6),
  /** Icono en el color de su marca o en el color del texto. */
  iconColor: z.enum(["brand", "text"]).default("brand"),
});
export type SocialLayer = z.infer<typeof SocialLayer>;

/** Estilo y zona de los subtítulos automáticos (el texto viene de la transcripción). */
export const Captions = z.object({
  mode: z.enum(["karaoke", "word", "phrase"]).default("karaoke"),
  maxWords: z.number().int().min(1).max(8).default(3),
  /** Color de la palabra que se está diciendo (karaoke / palabra a palabra). */
  highlight: z.string().default("#ffd60a"),
  /** Zona y estilo del texto (su campo `text` no se usa). */
  layer: TextLayer,
});
export type Captions = z.infer<typeof Captions>;

export const Template = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().default(""),
  canvas: z.object({ w: z.number().int(), h: z.number().int() }),
  background: Background,
  /** Orden de dibujo: el primero queda abajo. */
  slots: z.array(Slot).min(1),
  /** Imágenes (logos), por encima de los slots y por debajo de los textos. */
  images: z.array(ImageLayer).default([]),
  /** Banners de redes sociales (encima de las imágenes, debajo de los textos). */
  socials: z.array(SocialLayer).default([]),
  /** Textos, siempre por encima de todo. */
  texts: z.array(TextLayer).default([]),
  /** Subtítulos automáticos (opcional; si falta se usa el estilo por defecto). */
  captions: Captions.optional(),
});
export type Template = z.infer<typeof Template>;

/** Recortes del video original por rol: lo que el usuario marca en su stream. */
export type SourceCrops = Record<SourceRole, NormRect>;

export interface VideoInfo {
  width: number;
  height: number;
  duration: number;
  fps: number;
  hasAudio: boolean;
  codec: string;
}
