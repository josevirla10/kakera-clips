import { useEffect, useRef } from "react";
import { drawFrame } from "../core/preview/draw";
import { useT, type TKey } from "../i18n";
import { useSettings } from "../settings";
import { useApp, useTemplate } from "../store";

/** Zonas que la interfaz de TikTok/Shorts/Reels suele tapar (aproximado). */
const SAFE_ZONES: { x: number; y: number; w: number; h: number; label: TKey }[] = [
  { x: 0, y: 0, w: 1, h: 0.07, label: "preview.zoneTop" },
  { x: 0.84, y: 0.36, w: 0.16, h: 0.48, label: "preview.zoneButtons" },
  { x: 0, y: 0.8, w: 0.84, h: 0.2, label: "preview.zoneCaption" },
];

/** Vista previa 9:16 en vivo, dibujada con el mismo modelo que usa el render. */
export function PreviewCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tr = useT();
  const template = useTemplate();
  const { crops, info, videoEl } = useApp();
  const showSafeZones = useSettings((s) => s.settings.editor.showSafeZones);
  const update = useSettings((s) => s.update);
  const state = useRef({ template, crops, info, videoEl });
  state.current = { template, crops, info, videoEl };

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    let raf = 0;
    const loop = () => {
      const { template, crops, info, videoEl } = state.current;
      if (info && videoEl) drawFrame(ctx, videoEl, info, template, crops);
      else {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = "#0b0b10";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        drawPlaceholder(ctx, canvas.width / template.canvas.w);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const drawPlaceholder = (ctx: CanvasRenderingContext2D, s: number) => {
    const t = state.current.template;
    ctx.setTransform(s, 0, 0, s, 0, 0);
    for (const slot of t.slots) {
      ctx.fillStyle = slot.role === "camera" ? "#2a1f3d" : "#14262a";
      ctx.beginPath();
      ctx.roundRect(slot.rect.x * t.canvas.w, slot.rect.y * t.canvas.h, slot.rect.w * t.canvas.w, slot.rect.h * t.canvas.h, Math.min(slot.style.radius, 400));
      ctx.fill();
    }
  };

  return (
    <div className="preview">
      <div className="stage">
      <div className="phone">
        <canvas ref={canvasRef} width={540} height={960} />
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
