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

/** La cara "de webcam": la que aparece en más fotogramas distintos en la misma zona. */
export function pickWebcamFace(faces: Face[], minScore = 0.5): NormRect | null {
  const clusters: Cluster[] = [];
  for (const f of faces.filter((x) => x.score >= minScore)) {
    const c = center(f.box);
    const hit = clusters.find((k) => Math.hypot(k.cx - c.x, k.cy - c.y) < Math.max(0.06, f.box.w));
    if (hit) {
      hit.faces.push(f);
      hit.cx = median(hit.faces.map((x) => center(x.box).x));
      hit.cy = median(hit.faces.map((x) => center(x.box).y));
    } else clusters.push({ faces: [f], cx: c.x, cy: c.y });
  }
  if (!clusters.length) return null;
  const frames = (k: Cluster) => new Set(k.faces.map((f) => f.frame)).size;
  const avgScore = (k: Cluster) => k.faces.reduce((n, f) => n + f.score, 0) / k.faces.length;
  clusters.sort((a, b) => frames(b) - frames(a) || avgScore(b) - avgScore(a));
  const best = clusters[0];
  const w = median(best.faces.map((f) => f.box.w));
  const h = median(best.faces.map((f) => f.box.h));
  return { x: best.cx - w / 2, y: best.cy - h / 2, w, h };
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
