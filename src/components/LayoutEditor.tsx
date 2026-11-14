import { useEffect, useRef, useState } from "react";
import type { Handle } from "../core/crop";
import { moveSlot, resizeSlot, snapTargets, type Guides } from "../core/layout";
import type { Slot, Template } from "../core/template/types";
import { useT } from "../i18n";
import { useSettings } from "../settings";
import { useApp, useTemplate } from "../store";

const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const NO_GUIDES: Guides = { x: [], y: [] };
const SNAP_PX = 8;

/** Capa de edición sobre el canvas 9:16: seleccionar, mover y redimensionar slots. */
export function LayoutEditor() {
  const t = useT();
  const template = useTemplate();
  const { selectedSlot, set, updateTemplate, undo, redo } = useApp();
  const snap = useSettings((s) => s.settings.editor.snap);
  const layerRef = useRef<HTMLDivElement>(null);
  const [guides, setGuides] = useState<Guides>(NO_GUIDES);

  const patchSlot = (tpl: Template, id: string, patch: Partial<Slot>, key: string) =>
    updateTemplate({ ...tpl, slots: tpl.slots.map((s) => (s.id === id ? { ...s, ...patch } : s)) }, key);

  const startDrag = (slot: Slot, handle: Handle | "move") => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    set({ selectedSlot: slot.id });
    const box = layerRef.current!.getBoundingClientRect();
    const tpl = template;
    const start = slot.rect;
    const ox = e.clientX;
    const oy = e.clientY;
    const key = `drag:${slot.id}:${Date.now()}`;
    const targets = snapTargets(tpl, slot.id);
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
      patchSlot(tpl, slot.id, { rect: res.rect }, key);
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
      const tpl = useApp.getState().templates.find((x) => x.id === useApp.getState().templateId);
      const id = useApp.getState().selectedSlot;
      const slot = tpl?.slots.find((s) => s.id === id);
      if (!tpl || !slot) return;
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        set({ selectedSlot: null });
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && tpl.slots.length > 1) {
        e.preventDefault();
        updateTemplate({ ...tpl, slots: tpl.slots.filter((s) => s.id !== slot.id) }, `delete:${Date.now()}`);
        set({ selectedSlot: null });
        return;
      }
      const stepX = (e.shiftKey ? 10 : 1) / tpl.canvas.w;
      const stepY = (e.shiftKey ? 10 : 1) / tpl.canvas.h;
      const d = { ArrowLeft: [-stepX, 0], ArrowRight: [stepX, 0], ArrowUp: [0, -stepY], ArrowDown: [0, stepY] }[e.key];
      if (!d) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      patchSlot(tpl, slot.id, { rect: moveSlot(slot.rect, d[0], d[1], null, 0).rect }, `nudge:${slot.id}`);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  return (
    <div className="layout-layer" ref={layerRef} onPointerDown={() => set({ selectedSlot: null })}>
      {template.slots.map((slot, i) => {
        const r = slot.rect;
        const selected = slot.id === selectedSlot;
        return (
          <div
            key={slot.id}
            className={`layout-slot role-${slot.role} ${selected ? "selected" : ""}`}
            style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%`, zIndex: 2 + i + (selected ? 100 : 0) }}
            onPointerDown={startDrag(slot, "move")}
          >
            <span className="layout-label">{t(`roles.${slot.role}`)}</span>
            {selected && HANDLES.map((h) => <i key={h} className={`handle ${h}`} onPointerDown={startDrag(slot, h)} />)}
          </div>
        );
      })}
      {guides.x.map((g) => <div key={`gx${g}`} className="guide v" style={{ left: `${g * 100}%` }} />)}
      {guides.y.map((g) => <div key={`gy${g}`} className="guide h" style={{ top: `${g * 100}%` }} />)}
    </div>
  );
}
