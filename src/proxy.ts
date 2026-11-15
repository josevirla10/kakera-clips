/**
 * Vista previa con proxy: si el reproductor no puede abrir el video (MKV, HEVC...),
 * se genera una copia ligera solo para previsualizar. La exportación siempre usa el original.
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
  error: string | null;
}

export const useProxy = create<ProxyState>(() => ({ state: "none", progress: 0, forPath: null, error: null }));

let initialized = false;
export function initProxy() {
  if (initialized) return;
  initialized = true;
  listen<number>("proxy-progress", (e) => useProxy.setState({ progress: e.payload }));
  // Al abrir otro video, olvidar el proxy anterior
  useApp.subscribe((s, prev) => {
    if (s.videoPath !== prev.videoPath && s.videoPath !== useProxy.getState().forPath) {
      useProxy.setState({ state: "none", progress: 0, forPath: null, error: null });
    }
  });
}

/** Llamar cuando el <video> falla al cargar el original. */
export async function createProxyForCurrent() {
  const { videoPath, info } = useApp.getState();
  const p = useProxy.getState();
  if (!videoPath || !info || p.state === "creating" || (p.forPath === videoPath && p.state !== "none")) return;
  useProxy.setState({ state: "creating", progress: 0, forPath: videoPath, error: null });
  try {
    const proxy = await invoke<string>("make_proxy", { path: videoPath, duration: info.duration });
    if (useApp.getState().videoPath !== videoPath) return;
    useApp.getState().set({ videoSrc: convertFileSrc(proxy) });
    useProxy.setState({ state: "ready", progress: 1 });
  } catch (e) {
    useProxy.setState({ state: "failed", error: String(e) });
  }
}
