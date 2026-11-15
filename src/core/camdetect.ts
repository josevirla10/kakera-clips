/**
 * Detección automática de la cámara: de las caras encontradas en varios fotogramas,
 * elige la que se repite en el mismo sitio (la webcam; las caras del juego cambian)
 * y construye un recorte alrededor con la proporción del espacio de la plantilla.
 */
import type { NormRect } from "./template/types";

export interface Face {
  /** Caja normalizada (0–1) en el video. */
  box: NormRect;
  score: number;
  /** Fotograma en el que apareció. */
  frame: number;
}

/** Grupo de caras que aparecen en el mismo sitio en distintos fotogramas. */
interface Cluster {
  faces: Face[];
  cx: number;
  cy: number;
}

const center = (b: NormRect) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Caras candidatas a webcam, de la más probable a la menos.
 * Puntuación: aparece en muchos fotogramas (también fuera del clip: la webcam está todo el stream
 * en el mismo sitio, las caras del juego cambian de escena) + cerca de un borde + tamaño moderado.
 */
export function rankWebcamFaces(faces: Face[], totalFrames: number, minScore = 0.4): NormRect[] {
  const clusters: Cluster[] = [];
  for (const f of faces.filter((x) => x.score >= minScore)) {
    const c = center(f.box);
    const hit = clusters.find((k) => Math.hypot(k.cx - c.x, k.cy - c.y) < Math.max(0.04, f.box.w * 0.8));
    if (hit) {
      hit.faces.push(f);
      hit.cx = median(hit.faces.map((x) => center(x.box).x));
      hit.cy = median(hit.faces.map((x) => center(x.box).y));
    } else clusters.push({ faces: [f], cx: c.x, cy: c.y });
  }
  const F = Math.max(1, totalFrames);
  const scored = clusters.map((k) => {
    const presence = new Set(k.faces.map((f) => f.frame)).size / F;
    const edge = 1 - Math.min(k.cx, 1 - k.cx, k.cy, 1 - k.cy) * 2; // 1 = pegada al borde, 0 = centro
    const w = median(k.faces.map((f) => f.box.w));
    const h = median(k.faces.map((f) => f.box.h));
    const big = Math.min(1, (w * h) / 0.04); // caras de más del 4 % del fotograma: típicas del juego
    const conf = k.faces.reduce((n, f) => n + f.score, 0) / k.faces.length;
    return { box: { x: k.cx - w / 2, y: k.cy - h / 2, w, h }, score: presence * 3 + edge - big * 1.5 + conf * 0.5 };
  });
  return scored.sort((a, b) => b.score - a.score).map((x) => x.box);
}

/** La cara "de webcam" más probable (o null si no hay caras). */
export function pickWebcamFace(faces: Face[], minScore = 0.5): NormRect | null {
  const frames = new Set(faces.map((f) => f.frame)).size;
  return rankWebcamFaces(faces, frames, minScore)[0] ?? null;
}

/** Zonas solapadas (3×3, cada una la mitad del fotograma) para encontrar caras pequeñas. */
export function tileRects(): NormRect[] {
  const out: NormRect[] = [];
  for (const y of [0, 0.25, 0.5]) for (const x of [0, 0.25, 0.5]) out.push({ x, y, w: 0.5, h: 0.5 });
  return out;
}

const iou = (a: NormRect, b: NormRect) => {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return inter / (a.w * a.h + b.w * b.h - inter || 1);
};

/** Une detecciones repetidas de la misma cara en un fotograma (zonas solapadas). */
export function mergeDetections(faces: Face[]): Face[] {
  const out: Face[] = [];
  for (const f of [...faces].sort((a, b) => b.score - a.score)) {
    if (!out.some((o) => o.frame === f.frame && iou(o.box, f.box) > 0.3)) out.push(f);
  }
  return out;
}

/** Momentos repartidos por todo el video (evitando el principio y el final). */
export function wideSampleTimes(duration: number, n = 8): number[] {
  const a = duration * 0.03;
  const b = duration * 0.97;
  return Array.from({ length: n }, (_, i) => a + ((b - a) * (i + 0.5)) / n);
}

/**
 * Recorte de cámara alrededor de la cara: la cara ocupa ~1/3 del alto y queda algo por encima
 * del centro (encuadre típico de webcam). `aspect` = ancho/alto en píxeles del espacio destino.
 */
export function cameraCropFromFace(face: NormRect, aspect: number, vw: number, vh: number): NormRect {
  let h = Math.min(1, face.h * 3);
  let w = (h * vh * aspect) / vw;
  if (w > 1) {
    w = 1;
    h = (w * vw) / (vh * aspect);
  }
  const c = center(face);
  const x = Math.min(1 - w, Math.max(0, c.x - w / 2));
  const y = Math.min(1 - h, Math.max(0, c.y - h * 0.42));
  return { x, y, w, h };
}

/** Momentos a analizar: repartidos dentro del clip (evitando los extremos). */
export function sampleTimes(start: number, end: number, n = 6): number[] {
  const d = Math.max(0.1, end - start);
  return Array.from({ length: n }, (_, i) => start + (d * (i + 0.5)) / n);
}

/** Fotograma en escala de grises (para buscar el borde del recuadro de la webcam). */
export interface GrayFrame {
  data: Uint8Array;
  w: number;
  h: number;
}

/**
 * Busca el recuadro de la webcam alrededor de la cara: sus bordes están fijos en todos los
 * fotogramas, mientras que los del juego cambian. Promediando el gradiente de varios fotogramas,
 * el marco del overlay destaca. Si un lado no tiene borde claro, se usa el borde del video
 * (si la webcam está pegada a él) o se devuelve null para usar el recorte alrededor de la cara.
 */
export function findOverlayBox(frames: GrayFrame[], face: NormRect, strength = 2.2): NormRect | null {
  if (!frames.length) return null;
  const { w, h } = frames[0];
  const fx0 = Math.round(face.x * w);
  const fx1 = Math.round((face.x + face.w) * w);
  const fy0 = Math.round(face.y * h);
  const fy1 = Math.round((face.y + face.h) * h);
  const fw = Math.max(4, fx1 - fx0);
  const fh = Math.max(4, fy1 - fy0);
  // Imagen promedio: lo que cambia (el juego) se difumina; el marco fijo de la webcam queda nítido
  const mean = new Float32Array(w * h);
  for (const f of frames) for (let i = 0; i < mean.length; i++) mean[i] += f.data[i];
  for (let i = 0; i < mean.length; i++) mean[i] /= frames.length;
  const at = (x: number, y: number) => mean[y * w + x];

  // Fuerza del borde vertical en cada columna (filas alrededor de la cara)
  const colScore = (x: number, y0: number, y1: number) => {
    let n = 0;
    for (let y = y0; y <= y1; y++) n += Math.abs(at(x + 1, y) - at(x - 1, y));
    return n / (y1 - y0 + 1);
  };
  const rowScore = (y: number, x0: number, x1: number) => {
    let n = 0;
    for (let x = x0; x <= x1; x++) n += Math.abs(at(x, y + 1) - at(x, y - 1));
    return n / (x1 - x0 + 1);
  };
  const peak = (lo: number, hi: number, score: (i: number) => number) => {
    lo = Math.max(1, Math.round(lo));
    hi = Math.round(hi);
    if (hi - lo < 3) return null;
    const vals: { i: number; v: number }[] = [];
    for (let i = lo; i <= hi; i++) vals.push({ i, v: score(i) });
    const sorted = vals.map((x) => x.v).sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length / 2)] || 1e-6;
    const best = vals.reduce((a, b) => (b.v > a.v ? b : a));
    return best.v >= strength * med && best.v > 4 ? best.i : null;
  };

  const ry0 = Math.max(1, fy0 - fh);
  const ry1 = Math.min(h - 2, fy1 + fh);
  // Izquierda y derecha: el borde más marcado cerca de la cara (o el borde del video)
  let left = peak(fx0 - 5 * fw, fx0 - 0.3 * fw, (x) => colScore(x, ry0, ry1));
  if (left === null && fx0 - 5 * fw <= 2) left = 0;
  let right = peak(fx1 + 0.3 * fw, Math.min(w - 2, fx1 + 5 * fw), (x) => colScore(x, ry0, ry1));
  if (right === null && fx1 + 5 * fw >= w - 3) right = w;
  if (left === null || right === null) return null;
  const cx0 = Math.max(1, left);
  const cx1 = Math.min(w - 2, right);
  let top = peak(fy0 - 4 * fh, fy0 - 0.3 * fh, (y) => rowScore(y, cx0, cx1));
  if (top === null && fy0 - 4 * fh <= 2) top = 0;
  let bottom = peak(fy1 + 0.3 * fh, Math.min(h - 2, fy1 + 6 * fh), (y) => rowScore(y, cx0, cx1));
  if (bottom === null && fy1 + 6 * fh >= h - 3) bottom = h;
  if (top === null || bottom === null) return null;
  // Un píxel hacia dentro para no incluir la línea del marco
  const x = (left === 0 ? 0 : left + 2) / w;
  const y = (top === 0 ? 0 : top + 2) / h;
  const r = { x, y, w: (right === w ? w : right - 2) / w - x, h: (bottom === h ? h : bottom - 2) / h - y };
  // Debe contener la cara y no ser absurdo (ni minúsculo ni casi todo el video)
  const ok = r.w > face.w && r.h > face.h && r.w < 0.8 && r.h < 0.8 && r.x <= face.x && r.x + r.w >= face.x + face.w;
  return ok ? r : null;
}
