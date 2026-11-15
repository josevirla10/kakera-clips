/**
 * Vista previa con proxy: copia ligera (540p) solo para previsualizar. Se usa sola si el reproductor
 * no puede abrir el video (MKV, HEVC...) o a mano con "Vista previa ligera" (videos 4K pesados).
 * La exportación siempre usa el original.
 */
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { useApp } from "./store";

interface ProxyState {
  state: "none" | "creating" | "ready" | "failed";
  progress: number;
  /** Video original para el que se creó (para ignorar resultados de un video anterior). */
  forPath: string | null;
  /** Ruta del proxy ya creado (se reutiliza al volver a activarlo). */
  proxyPath: string | null;
  /** La vista previa está usando el proxy ahora mismo. */
  active: boolean;
  error: string | null;
}

export const useProxy = create<ProxyState>(() => ({ state: "none", progress: 0, forPath: null, proxyPath: null, active: false, error: null }));

let initialized = false;
export function initProxy() {
  if (initialized) return;
  initialized = true;
  listen<number>("proxy-progress", (e) => useProxy.setState({ progress: e.payload }));
  // Al abrir otro video, olvidar el proxy anterior
  useApp.subscribe((s, prev) => {
    if (s.videoPath !== prev.videoPath && s.videoPath !== useProxy.getState().forPath) {
      useProxy.setState({ state: "none", progress: 0, forPath: null, proxyPath: null, active: false, error: null });
    }
  });
}

/** Crea (o reutiliza) el proxy del video actual y lo pone en la vista previa. */
export async function createProxyForCurrent() {
  const { videoPath, info } = useApp.getState();
  const p = useProxy.getState();
  if (!videoPath || !info || p.state === "creating") return;
  if (p.forPath === videoPath && p.proxyPath) {
    useApp.getState().set({ videoSrc: convertFileSrc(p.proxyPath) });
    useProxy.setState({ active: true });
    return;
  }
  if (p.forPath === videoPath && p.state === "failed") return;
  useProxy.setState({ state: "creating", progress: 0, forPath: videoPath, error: null });
  try {
    const proxy = await invoke<string>("make_proxy", { path: videoPath, duration: info.duration });
    if (useApp.getState().videoPath !== videoPath) return;
    useApp.getState().set({ videoSrc: convertFileSrc(proxy) });
    useProxy.setState({ state: "ready", progress: 1, proxyPath: proxy, active: true });
  } catch (e) {
    useProxy.setState({ state: "failed", error: String(e) });
  }
}

/** Botón "Vista previa ligera": usar el proxy o volver al original. */
export function setLightPreview(on: boolean) {
  const { videoPath } = useApp.getState();
  if (!videoPath) return;
  if (on) void createProxyForCurrent();
  else {
    useApp.getState().set({ videoSrc: convertFileSrc(videoPath) });
    useProxy.setState({ active: false });
  }
}
