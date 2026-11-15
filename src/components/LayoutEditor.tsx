import { useEffect, useRef, useState } from "react";
import type { Handle } from "../core/crop";
import { moveSlot, resizeSlot, snapTargets, type Guides } from "../core/layout";
import type { NormRect, Template } from "../core/template/types";
import { DEFAULT_CAPTIONS } from "../core/captions";
import { useT } from "../i18n";
import { useSettings } from "../settings";
import { useApp, useTemplate } from "../store";

const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const NO_GUIDES: Guides = { x: [], y: [] };
const SNAP_PX = 8;

/** Capa editable: un espacio de video o un texto. Ambos se mueven igual (por su rectángulo). */
interface Layer {
  id: string;
  kind: "slot" | "text" | "image" | "social" | "captions";
  rect: NormRect;
  label: string;
  className: string;
}

/** Cambia el rectángulo de una capa (espacio o texto) en una copia de la plantilla. */
/** Id reservado para la zona de subtítulos en el editor. */
export const CAPTIONS_ID = "__captions";

export function withLayerRect(tpl: Template, id: string, rect: NormRect): Template {
  if (id === CAPTIONS_ID) {
    const cfg = tpl.captions ?? DEFAULT_CAPTIONS;
    return { ...tpl, captions: { ...cfg, layer: { ...cfg.layer, rect } } };
  }
  if (tpl.slots.some((s) => s.id === id)) return { ...tpl, slots: tpl.slots.map((s) => (s.id === id ? { ...s, rect } : s)) };
  if (tpl.images.some((s) => s.id === id)) return { ...tpl, images: tpl.images.map((s) => (s.id === id ? { ...s, rect } : s)) };
  if (tpl.socials.some((s) => s.id === id)) return { ...tpl, socials: tpl.socials.map((s) => (s.id === id ? { ...s, rect } : s)) };
  return { ...tpl, texts: tpl.texts.map((x) => (x.id === id ? { ...x, rect } : x)) };
}

/** Quita una capa; nunca deja la plantilla sin espacios de video. */
export function withoutLayer(tpl: Template, id: string): Template | null {
  if (tpl.slots.some((s) => s.id === id)) return tpl.slots.length > 1 ? { ...tpl, slots: tpl.slots.filter((s) => s.id !== id) } : null;
  return { ...tpl, images: tpl.images.filter((x) => x.id !== id), socials: tpl.socials.filter((x) => x.id !== id), texts: tpl.texts.filter((x) => x.id !== id) };
}

/** Capa de edición sobre el canvas 9:16: seleccionar, mover y redimensionar espacios y textos. */
export function LayoutEditor() {
  const t = useT();
  const template = useTemplate();
  const { selectedLayer, set, updateTemplate, undo, redo, subsPanel, transcript } = useApp();
  const captionsRect = (template.captions ?? DEFAULT_CAPTIONS).layer.rect;
  const snap = useSettings((s) => s.settings.editor.snap);
  const layerRef = useRef<HTMLDivElement>(null);
  const [guides, setGuides] = useState<Guides>(NO_GUIDES);

  const layers: Layer[] = [
    ...template.slots.map((s) => ({ id: s.id, kind: "slot" as const, rect: s.rect, label: t(`roles.${s.role}`), className: `role-${s.role}` })),
    ...template.images.map((x) => ({ id: x.id, kind: "image" as const, rect: x.rect, label: t("brand.logo"), className: "role-image" })),
    ...template.socials.map((x) => ({ id: x.id, kind: "social" as const, rect: x.rect, label: t("social.layer"), className: "role-image" })),
    ...template.texts.map((x) => ({ id: x.id, kind: "text" as const, rect: x.rect, label: t("text.layer"), className: "role-text" })),
    // La zona de subtítulos se muestra con el panel abierto o si ya hay transcripción
    ...(subsPanel || transcript ? [{ id: CAPTIONS_ID, kind: "captions" as const, rect: captionsRect, label: t("subs.zone"), className: "role-captions" }] : []),
  ];

  const startDrag = (layer: Layer, handle: Handle | "move") => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    set({ selectedLayer: layer.id });
    const box = layerRef.current!.getBoundingClientRect();
    const tpl = template;
    const start = layer.rect;
    const ox = e.clientX;
    const oy = e.clientY;
    const key = `drag:${layer.id}:${Date.now()}`;
    const targets = snapTargets(tpl, layer.id);
    const tol = SNAP_PX / box.height;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - ox) / box.width;
      const dy = (ev.clientY - oy) / box.height;
      const useSnap = snap !== ev.altKey ? targets : null;
      const res =
        handle === "move"
          ? moveSlot(start, dx, dy, useSnap, tol)
          : resizeSlot(start, handle, dx, dy, tpl.canvas, ev.shiftKey, useSnap, tol);
      setGuides(res.guides);
      updateTemplate(withLayerRect(tpl, layer.id, res.rect), key);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setGuides(NO_GUIDES);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // Teclado: flechas mueven, Supr elimina, Ctrl+Z / Ctrl+Y deshacen/rehacen, Esc deselecciona
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || useSettings.getState().open) return;
      const k = e.key.toLowerCase();
      if (e.ctrlKey && (k === "z" || k === "y")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (k === "y" || e.shiftKey) redo();
        else undo();
        return;
      }
      const st = useApp.getState();
      const tpl = st.templates.find((x) => x.id === st.templateId);
      const id = st.selectedLayer;
      const rect =
        id === CAPTIONS_ID
          ? (tpl?.captions ?? DEFAULT_CAPTIONS).layer.rect
          : [...(tpl?.slots ?? []), ...(tpl?.images ?? []), ...(tpl?.socials ?? []), ...(tpl?.texts ?? [])].find((l) => l.id === id)?.rect;
      if (!tpl || !id || !rect) return;
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        set({ selectedLayer: null });
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && id !== CAPTIONS_ID) {
        const next = withoutLayer(tpl, id);
        if (!next) return;
        e.preventDefault();
        updateTemplate(next, `delete:${Date.now()}`);
        set({ selectedLayer: null });
        return;
      }
      const stepX = (e.shiftKey ? 10 : 1) / tpl.canvas.w;
      const stepY = (e.shiftKey ? 10 : 1) / tpl.canvas.h;
      const d = { ArrowLeft: [-stepX, 0], ArrowRight: [stepX, 0], ArrowUp: [0, -stepY], ArrowDown: [0, stepY] }[e.key];
      if (!d) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      updateTemplate(withLayerRect(tpl, id, moveSlot(rect, d[0], d[1], null, 0).rect), `nudge:${id}`);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  return (
    <div className="layout-layer" ref={layerRef} onPointerDown={() => set({ selectedLayer: null })}>
      {layers.map((layer, i) => {
        const r = layer.rect;
        const selected = layer.id === selectedLayer;
        return (
          <div
            key={layer.id}
            className={`layout-slot ${layer.className} ${selected ? "selected" : ""}`}
            style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%`, zIndex: 2 + i + (selected ? 100 : 0) }}
            onPointerDown={startDrag(layer, "move")}
          >
            <span className="layout-label">{layer.label}</span>
            {selected && HANDLES.map((h) => <i key={h} className={`handle ${h}`} onPointerDown={startDrag(layer, h)} />)}
          </div>
        );
      })}
      {guides.x.map((g) => <div key={`gx${g}`} className="guide v" style={{ left: `${g * 100}%` }} />)}
      {guides.y.map((g) => <div key={`gy${g}`} className="guide h" style={{ top: `${g * 100}%` }} />)}
    </div>
  );
}
