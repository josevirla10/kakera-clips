/**
 * Detección automática de la cámara con MediaPipe Face Detector (Apache 2.0, corre localmente).
 * Los fotogramas los extrae FFmpeg (funciona con cualquier formato, también con proxy).
 */
import { invoke } from "@tauri-apps/api/core";
import { FaceDetector, FilesetResolver } from "@mediapipe/tasks-vision";
import wasmLoaderPath from "../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url";
import wasmBinaryPath from "../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url";
import modelUrl from "./assets/models/blaze_face_short_range.tflite?url";
import { cameraCropFromFace, findOverlayBox, mergeDetections, rankWebcamFaces, sampleTimes, tileRects, wideSampleTimes, type Face, type GrayFrame } from "./core/camdetect";
import { roleAspect } from "./core/geometry";
import type { NormRect } from "./core/template/types";
import { useApp } from "./store";

let detector: Promise<FaceDetector> | null = null;

function getDetector(): Promise<FaceDetector> {
  detector ??= (async () => {
    // FilesetResolver con rutas locales empaquetadas por Vite (sin descargar nada)
    void FilesetResolver;
    return FaceDetector.createFromOptions(
      { wasmLoaderPath, wasmBinaryPath },
      { baseOptions: { modelAssetPath: modelUrl, delegate: "CPU" }, runningMode: "IMAGE", minDetectionConfidence: 0.5 },
    );
  })();
  detector.catch(() => (detector = null));
  return detector;
}

async function frameBitmap(path: string, time: number): Promise<ImageBitmap> {
  // 1920 px de ancho: la cara de una webcam pequeña sigue siendo detectable
  const bytes = await invoke<ArrayBuffer>("grab_frame", { path, time, width: 1920 });
  return createImageBitmap(new Blob([bytes], { type: "image/png" }));
}

/** Caras de un fotograma: fotograma completo + 9 zonas solapadas (para caras pequeñas). */
async function facesIn(det: FaceDetector, bmp: ImageBitmap, frame: number): Promise<Face[]> {
  const out: Face[] = [];
  const add = (res: ReturnType<FaceDetector["detect"]>, region: { x: number; y: number; w: number; h: number }, rw: number, rh: number) => {
    for (const d of res.detections) {
      const b = d.boundingBox;
      if (!b) continue;
      out.push({
        box: { x: region.x + (b.originX / rw) * region.w, y: region.y + (b.originY / rh) * region.h, w: (b.width / rw) * region.w, h: (b.height / rh) * region.h },
        score: d.categories[0]?.score ?? 0,
        frame,
      });
    }
  };
  add(det.detect(bmp), { x: 0, y: 0, w: 1, h: 1 }, bmp.width, bmp.height);
  for (const t of tileRects()) {
    const tile = await createImageBitmap(bmp, Math.round(t.x * bmp.width), Math.round(t.y * bmp.height), Math.round(t.w * bmp.width), Math.round(t.h * bmp.height));
    add(det.detect(tile), t, tile.width, tile.height);
    tile.close();
  }
  return out;
}

/**
 * Recortes de cámara candidatos (el más probable primero). Analiza fotogramas del clip y de todo
 * el video: la webcam está siempre en el mismo sitio; las caras del juego cambian de escena.
 */
/** Fotograma reducido a 640 px en escala de grises (para buscar el marco de la webcam). */
function toGray(bmp: ImageBitmap): GrayFrame {
  const w = 640;
  const h = Math.round((bmp.height * w) / bmp.width);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;
  const data = new Uint8Array(w * h);
  for (let i = 0; i < data.length; i++) data[i] = (rgba[i * 4] * 299 + rgba[i * 4 + 1] * 587 + rgba[i * 4 + 2] * 114) / 1000;
  return { data, w, h };
}

/** Todas las caras encontradas en los fotogramas analizados (también útil para depurar). */
export async function collectFaces(): Promise<{ faces: Face[]; frames: number; grays: GrayFrame[] }> {
  const s = useApp.getState();
  if (!s.videoPath || !s.info) return { faces: [], frames: 0, grays: [] };
  const det = await getDetector();
  const times = [...sampleTimes(s.inPoint, s.outPoint, 4), ...wideSampleTimes(s.info.duration, 8)];
  let faces: Face[] = [];
  const grays: GrayFrame[] = [];
  for (let i = 0; i < times.length; i++) {
    const bmp = await frameBitmap(s.videoPath, times[i]).catch(() => null);
    if (!bmp) continue;
    grays.push(toGray(bmp));
    faces = faces.concat(await facesIn(det, bmp, i));
    bmp.close();
  }
  return { faces, frames: grays.length, grays };
}

export async function detectCameraCandidates(): Promise<NormRect[]> {
  const s = useApp.getState();
  if (!s.videoPath || !s.info) return [];
  const { faces, frames, grays } = await collectFaces();
  const ranked = rankWebcamFaces(mergeDetections(faces), frames).slice(0, 5);
  const tpl = s.templates.find((t) => t.id === s.templateId) ?? s.templates[0];
  const aspect = roleAspect(tpl, "camera") ?? 4 / 3;
  // Si se ve el marco del recuadro de la webcam, se recorta justo a él; si no, alrededor de la cara
  return ranked.map((face) => findOverlayBox(grays, face) ?? cameraCropFromFace(face, aspect, s.info!.width, s.info!.height));
}

/** Compatibilidad: el recorte más probable (o null). */
export async function detectCameraCrop(): Promise<NormRect | null> {
  return (await detectCameraCandidates())[0] ?? null;
}
