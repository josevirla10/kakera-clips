/**
 * Detección automática de la cámara con MediaPipe Face Detector (Apache 2.0, corre localmente).
 * Los fotogramas los extrae FFmpeg (funciona con cualquier formato, también con proxy).
 */
import { invoke } from "@tauri-apps/api/core";
import { FaceDetector, FilesetResolver } from "@mediapipe/tasks-vision";
import wasmLoaderPath from "../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url";
import wasmBinaryPath from "../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url";
import modelUrl from "./assets/models/blaze_face_short_range.tflite?url";
import { cameraCropFromFace, pickWebcamFace, sampleTimes, type Face } from "./core/camdetect";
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
  const bytes = await invoke<ArrayBuffer>("grab_frame", { path, time });
  return createImageBitmap(new Blob([bytes], { type: "image/png" }));
}

/** Detecta la webcam en el tramo marcado y devuelve el recorte de cámara (o null si no hay cara). */
export async function detectCameraCrop(): Promise<NormRect | null> {
  const s = useApp.getState();
  if (!s.videoPath || !s.info) return null;
  const det = await getDetector();
  const faces: Face[] = [];
  const times = sampleTimes(s.inPoint, s.outPoint, 6);
  for (let i = 0; i < times.length; i++) {
    const bmp = await frameBitmap(s.videoPath, times[i]).catch(() => null);
    if (!bmp) continue;
    const res = det.detect(bmp);
    for (const d of res.detections) {
      const b = d.boundingBox;
      if (!b) continue;
      faces.push({
        box: { x: b.originX / bmp.width, y: b.originY / bmp.height, w: b.width / bmp.width, h: b.height / bmp.height },
        score: d.categories[0]?.score ?? 0,
        frame: i,
      });
    }
    bmp.close();
  }
  const face = pickWebcamFace(faces);
  if (!face) return null;
  const tpl = s.templates.find((t) => t.id === s.templateId) ?? s.templates[0];
  const aspect = roleAspect(tpl, "camera") ?? 4 / 3;
  return cameraCropFromFace(face, aspect, s.info.width, s.info.height);
}
