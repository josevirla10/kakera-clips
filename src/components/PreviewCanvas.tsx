import { useEffect, useRef, useState } from "react";
import { rectPx } from "../core/geometry";
import { drawCaptionsAt, drawFrame, drawPlaceholderSlot, getPlaceholderPalette, setPlaceholderPalette } from "../core/preview/draw";
import { drawTextLayer } from "../core/text";
import { drawImageLayer, getImage } from "../core/images";
import { drawSocialLayer } from "../core/social";
import { useT, type TKey } from "../i18n";
import { useSettings } from "../settings";
import { LayoutEditor } from "./LayoutEditor";
import { segmentsOf, useApp, useTemplate } from "../store";
import { segmentAt, zoomAt } from "../core/segments";

/** Zonas que la interfaz de TikTok/Shorts/Reels suele tapar (aproximado). */
const SAFE_ZONES: { x: number; y: number; w: number; h: number; label: TKey }[] = [
  { x: 0, y: 0, w: 1, h: 0.07, label: "preview.zoneTop" },
  { x: 0.84, y: 0.36, w: 0.16, h: 0.48, label: "preview.zoneButtons" },
  { x: 0, y: 0.8, w: 0.84, h: 0.2, label: "preview.zoneCaption" },
];

/** Vista previa 9:16 en vivo, dibujada con el mismo modelo que usa el render. */
export function PreviewCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const phoneRef = useRef<HTMLDivElement>(null);
  const previewQuality = useSettings((s) => s.settings.editor.previewQuality);
  const [res, setRes] = useState({ w: 540, h: 960 });
  const tr = useT();
  const template = useTemplate();
  const { crops, info, videoEl, editMode, clipTitle, set, transcript, showCaptions, subsPanel } = useApp();
  const captionWords = showCaptions ? transcript?.words ?? null : null;
  const usesTitle = template.texts.some((x) => x.text.includes("{title}"));
  const showSafeZones = useSettings((s) => s.settings.editor.showSafeZones);
  const handle = useSettings((s) => s.settings.brand.handle);
  const socials = useSettings((s) => s.settings.brand.socials);
  const update = useSettings((s) => s.update);
  const labels = { camera: tr("roles.camera"), gameplay: tr("roles.gameplay") };
  const state = useRef({ template, crops, info, videoEl, labels, clipTitle, handle, captionWords, socials });
  state.current = { template, crops, info, videoEl, labels, clipTitle, handle, captionWords, socials };

  // Resolución interna del canvas según la calidad elegida (el dibujo escala solo con ella)
  const maxW = template.canvas.w;
  useEffect(() => {
    const el = phoneRef.current;
    if (!el) return;
    const compute = () => {
      let w: number;
      if (previewQuality === "performance") w = 540;
      else if (previewQuality === "high") w = maxW;
      // Automática: lo que realmente se ve en pantalla (incluye densidad de píxeles y tamaño de la interfaz)
      else w = Math.min(maxW, Math.max(360, el.clientWidth * (window.devicePixelRatio || 1)));
      w = Math.round(w / 2) * 2;
      const h = Math.round((w * 16) / 9 / 2) * 2;
      setRes((r) => (Math.abs(r.w - w) / r.w < 0.03 && r.h === h ? r : { w, h }));
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    // Cambios de densidad de píxeles (mover la ventana a otro monitor o cambiar el zoom)
    const mq = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    mq.addEventListener("change", compute);
    return () => {
      ro.disconnect();
      mq.removeEventListener("change", compute);
    };
  }, [previewQuality, maxW]);

  // El relleno de ejemplo usa los colores del tema: se relee cuando cambia el tema.
  useEffect(() => {
    const root = document.documentElement;
    const read = () => {
      const cs = getComputedStyle(root);
      const v = (k: string) => cs.getPropertyValue(`--${k}`).trim();
      setPlaceholderPalette({ frame: v("panel-sunken"), bg: v("panel-2"), camera: v("cam"), gameplay: v("game"), text: v("text") });
    };
    read();
    const mo = new MutationObserver(read);
    mo.observe(root, { attributes: true, attributeFilter: ["style", "data-theme"] });
    return () => mo.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    let raf = 0;
    const loop = () => {
      const { template, crops, info, videoEl, clipTitle, handle, socials } = state.current;
      if (info && videoEl) {
        // Zoom de énfasis del tramo actual (misma curva que la exportación)
        const app = useApp.getState();
        const segs = segmentsOf(app);
        const seg = segs[segmentAt(segs, videoEl.currentTime)];
        const zoom = seg.zoom && videoEl.currentTime >= app.inPoint ? { role: seg.zoom.role, z: zoomAt(seg.zoom.factor, videoEl.currentTime - seg.start) } : undefined;
        drawFrame(ctx, videoEl, info, template, crops, { title: clipTitle, handle, socials }, zoom);
        if (state.current.captionWords) drawCaptionsAt(ctx, template, state.current.captionWords, videoEl.currentTime);
      }
      else {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = getPlaceholderPalette().frame;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        drawPlaceholder(ctx, canvas.width / template.canvas.w);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const drawPlaceholder = (ctx: CanvasRenderingContext2D, s: number) => {
    const { template: t, labels, clipTitle, handle, socials } = state.current;
    ctx.setTransform(s, 0, 0, s, 0, 0);
    for (const slot of t.slots) {
      const w = slot.rect.w * t.canvas.w;
      const h = slot.rect.h * t.canvas.h;
      const r = Math.min(slot.style.radius, Math.min(w, h) / 2);
      drawPlaceholderSlot(ctx, slot.rect.x * t.canvas.w, slot.rect.y * t.canvas.h, w, h, r, slot.role, labels[slot.role]);
    }
    for (const layer of t.images) drawImageLayer(ctx, layer, rectPx(t, layer.rect), getImage(layer.asset));
    for (const layer of t.socials) drawSocialLayer(ctx, layer, rectPx(t, layer.rect), socials);
    for (const layer of t.texts) drawTextLayer(ctx, layer, rectPx(t, layer.rect), { title: clipTitle, handle });
  };

  return (
    <div className="preview">
      {usesTitle && (
        <input
          type="text"
          className="clip-title"
          value={clipTitle}
          maxLength={200}
          placeholder={tr("text.titlePlaceholder")}
          onChange={(e) => set({ clipTitle: e.target.value })}
        />
      )}
      <div className="stage">
      <div className="phone" ref={phoneRef}>
        <canvas ref={canvasRef} width={res.w} height={res.h} />
        {(editMode || subsPanel) && <LayoutEditor />}
        {showSafeZones && (
          <div className="safe-zones">
            {SAFE_ZONES.map((z) => (
              <div key={z.label} style={{ left: `${z.x * 100}%`, top: `${z.y * 100}%`, width: `${z.w * 100}%`, height: `${z.h * 100}%` }}>
                <span>{tr(z.label)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      </div>
      <label className="toggle">
        <input type="checkbox" checked={showSafeZones} onChange={(e) => update("editor", { showSafeZones: e.target.checked })} />
        {tr("preview.safeZones")}
      </label>
    </div>
  );
}
