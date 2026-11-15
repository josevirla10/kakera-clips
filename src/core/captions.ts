/**
 * Subtítulos: palabras con tiempos (de Whisper) → frases (cues) → estados para dibujar/exportar.
 * Tiempos en segundos. Funciones puras.
 */
import type { Captions, TextLayer } from "./template/types";

export interface Word {
  text: string;
  /** Segundos absolutos dentro del video original. */
  start: number;
  end: number;
}

export type CaptionMode = "karaoke" | "word" | "phrase";

export interface Cue {
  /** Índices [from, to) en el array de palabras. */
  from: number;
  to: number;
  start: number;
  end: number;
}

export interface GroupOptions {
  mode: CaptionMode;
  maxWords: number;
  /** Máximo de caracteres por frase (aprox. 2 líneas). */
  maxChars?: number;
  /** Una pausa más larga que esto corta la frase. */
  gap?: number;
}

const endsSentence = (w: string) => /[.!?…。]$/.test(w);

/** Agrupa palabras en frases: corta por número de palabras, longitud, pausas y fin de oración. */
export function groupCues(words: Word[], o: GroupOptions): Cue[] {
  const maxWords = o.mode === "word" ? 1 : Math.max(1, o.maxWords);
  const maxChars = o.maxChars ?? (o.mode === "phrase" ? 42 : 24);
  const gap = o.gap ?? 0.6;
  const cues: Cue[] = [];
  let from = 0;
  let chars = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const n = i - from;
    const pause = n > 0 && w.start - words[i - 1].end > gap;
    const tooLong = n > 0 && (n >= maxWords || chars + 1 + w.text.length > maxChars);
    const afterSentence = n > 0 && endsSentence(words[i - 1].text);
    if (pause || tooLong || afterSentence) {
      cues.push({ from, to: i, start: words[from].start, end: words[i - 1].end });
      from = i;
      chars = 0;
    }
    chars += (chars ? 1 : 0) + w.text.length;
  }
  if (from < words.length) cues.push({ from, to: words.length, start: words[from].start, end: words[words.length - 1].end });
  return cues;
}

/** Estado visible en el instante `t`: frase y palabra activa (o null si no hay subtítulo). */
export interface CaptionState {
  cue: number;
  /** Índice absoluto de la palabra resaltada; -1 en modo "frases". */
  word: number;
}

/** Cuánto se mantiene visible una frase después de su última palabra (si no empieza otra). */
const HOLD = 0.35;

export function stateAt(words: Word[], cues: Cue[], t: number, mode: CaptionMode): CaptionState | null {
  for (let c = 0; c < cues.length; c++) {
    const cue = cues[c];
    const next = cues[c + 1];
    const until = Math.min(cue.end + HOLD, next ? next.start : Infinity);
    if (t < cue.start || t >= until) continue;
    if (mode === "phrase") return { cue: c, word: -1 };
    let word = cue.from;
    for (let i = cue.from; i < cue.to; i++) if (words[i].start <= t) word = i;
    return { cue: c, word };
  }
  return null;
}

export interface TimedState {
  start: number;
  end: number;
  state: CaptionState | null;
}

/**
 * Línea de tiempo completa del tramo [clipStart, clipEnd] en estados constantes
 * (tiempos relativos al inicio del clip). Cada cambio de palabra = un estado nuevo.
 */
export function exportStates(words: Word[], cues: Cue[], mode: CaptionMode, clipStart: number, clipEnd: number): TimedState[] {
  const cuts = new Set<number>([clipStart, clipEnd]);
  cues.forEach((cue, c) => {
    const next = cues[c + 1];
    cuts.add(cue.start);
    cuts.add(Math.min(cue.end + HOLD, next ? next.start : Infinity));
    if (mode !== "phrase") for (let i = cue.from; i < cue.to; i++) cuts.add(words[i].start);
  });
  const times = [...cuts].filter((x) => x >= clipStart && x <= clipEnd).sort((a, b) => a - b);
  const out: TimedState[] = [];
  for (let i = 0; i < times.length - 1; i++) {
    const a = times[i];
    const b = times[i + 1];
    if (b - a < 0.001) continue;
    const state = stateAt(words, cues, (a + b) / 2, mode);
    const prev = out[out.length - 1];
    // Unir tramos consecutivos con el mismo estado
    if (prev && sameState(prev.state, state)) prev.end = b - clipStart;
    else out.push({ start: a - clipStart, end: b - clipStart, state });
  }
  return out;
}

const sameState = (a: CaptionState | null, b: CaptionState | null) => (a === null || b === null ? a === b : a.cue === b.cue && a.word === b.word);

/**
 * Reemplaza el texto de una frase (corrección del usuario) repartiendo su duración
 * entre las palabras nuevas en proporción a su longitud.
 */
export function replaceCueText(words: Word[], cue: Cue, text: string): Word[] {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  const before = words.slice(0, cue.from);
  const after = words.slice(cue.to);
  if (!tokens.length) return [...before, ...after];
  const total = tokens.reduce((n, t) => n + t.length, 0);
  const span = cue.end - cue.start;
  let t = cue.start;
  const replaced = tokens.map((tok, i) => {
    const d = (span * tok.length) / total;
    const w = { text: tok, start: t, end: i === tokens.length - 1 ? cue.end : t + d };
    t += d;
    return w;
  });
  return [...before, ...replaced, ...after];
}

/** Palabras que caen (al menos en parte) dentro del tramo del clip. */
export const wordsInRange = (words: Word[], start: number, end: number) => words.filter((w) => w.end > start && w.start < end);

export const cueText = (words: Word[], cue: Cue) => words.slice(cue.from, cue.to).map((w) => w.text).join(" ");


/** Estilo de subtítulos por defecto: tercio inferior, mayúsculas, contorno y resaltado amarillo. */
export const DEFAULT_CAPTIONS: Captions = {
  mode: "karaoke",
  maxWords: 3,
  highlight: "#ffd60a",
  layer: {
    id: "captions",
    text: "",
    rect: { x: 0.06, y: 0.7, w: 0.88, h: 0.13 },
    font: "Montserrat",
    size: 84,
    weight: 900,
    color: "#ffffff",
    align: "center",
    uppercase: true,
    stroke: { width: 10, color: "#000000" },
    shadow: true,
  } satisfies TextLayer,
};

/** Archivo ffconcat: cada imagen con su duración (la última se repite, como pide FFmpeg). */
export function ffconcatList(items: { file: string; duration: number }[]): string {
  const q = (p: string) => `'${p.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`;
  const lines = ["ffconcat version 1.0"];
  for (const it of items) lines.push(`file ${q(it.file)}`, `duration ${Math.max(0.001, it.duration).toFixed(3)}`);
  if (items.length) lines.push(`file ${q(items[items.length - 1].file)}`);
  return lines.join("\n") + "\n";
}
