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

export const Template = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().default(""),
  canvas: z.object({ w: z.number().int(), h: z.number().int() }),
  background: Background,
  /** Orden de dibujo: el primero queda abajo. */
  slots: z.array(Slot).min(1),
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
