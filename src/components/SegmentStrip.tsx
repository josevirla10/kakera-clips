import { useEffect, useRef, useState } from "react";
import { MIN_SEGMENT, type Segment, type Zoom } from "../core/segments";
import { isPreset } from "../core/template/library";
import type { SourceRole } from "../core/template/types";
import { useT, useTDynamic } from "../i18n";
import { segmentsOf, useApp } from "../store";

/**
 * Franja de tramos bajo la pista: cada tramo con su plantilla; se arrastran los bordes (cortes)
 * y un clic abre sus opciones (plantilla, zoom de énfasis, borrar corte).
 */
export function SegmentStrip({ view }: { view: { start: number; end: number } }) {
  const t = useT();
  const td = useTDynamic();
  const s = useApp();
  const segs = segmentsOf(s);
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<number | null>(null);
  const span = Math.max(view.end - view.start, 1e-6);
  const pct = (time: number) => ((time - view.start) / span) * 100;
  const name = (id: string) => {
    const tpl = s.templates.find((x) => x.id === id);
    return tpl ? (isPreset(id) ? td(`templates.${id}.name`, tpl.name) : tpl.name) : "?";
  };

  useEffect(() => {
    if (open === null) return;
    const close = (e: PointerEvent) => !(e.target as HTMLElement).closest(".seg-popover, .seg") && setOpen(null);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);

  /** Arrastrar el borde izquierdo de un tramo = mover su corte. */
  const dragCut = (seg: Segment, i: number) => (e: React.PointerEvent) => {
    if (!seg.cutId) return;
    e.preventDefault();
    e.stopPropagation();
    const box = ref.current!.getBoundingClientRect();
    const prev = segs[i - 1];
    const lo = prev.start + MIN_SEGMENT;
    const hi = seg.end - MIN_SEGMENT;
    const move = (ev: PointerEvent) => {
      const time = view.start + ((ev.clientX - box.left) / box.width) * span;
      s.updateCut(seg.cutId!, { time: Math.min(hi, Math.max(lo, time)) });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const setZoom = (seg: Segment, zoom: Zoom | undefined) => (seg.cutId ? s.updateCut(seg.cutId, { zoom }) : s.setBaseZoom(zoom));
  const setTpl = (seg: Segment, id: string) => {
    if (seg.cutId) s.updateCut(seg.cutId, { templateId: id });
    else if (s.cuts.length) s.set({ baseTemplateId: id });
    else s.setTemplate(id);
  };

  return (
    <div className="seg-strip" ref={ref}>
      {segs.map((seg, i) => {
        const left = Math.max(0, pct(seg.start));
        const right = Math.min(100, pct(seg.end));
        if (right <= 0 || left >= 100) return null;
        return (
          <div
            key={seg.cutId ?? "base"}
            className={`seg ${i % 2 ? "odd" : ""} ${open === i ? "open" : ""} ${seg.removed ? "removed" : ""}`}
            style={{ left: `${left}%`, width: `${right - left}%` }}
            onClick={() => setOpen(open === i ? null : i)}
            title={t("cuts.segmentTip")}
          >
            {seg.cutId && <i className="seg-edge" onPointerDown={dragCut(seg, i)} title={t("cuts.dragTip")} />}
            <span>
              {seg.removed ? `✂ ${t("cuts.removedLabel")}` : name(seg.templateId)}
              {seg.zoom && <b className="seg-zoom"> 🔍{seg.zoom.factor.toFixed(1)}×</b>}
            </span>
          </div>
        );
      })}
      {open !== null && segs[open] && (
        <SegmentPopover
          seg={segs[open]}
          left={Math.min(80, Math.max(0, pct(segs[open].start)))}
          onTemplate={(id) => setTpl(segs[open], id)}
          onZoom={(z) => setZoom(segs[open], z)}
          onDelete={segs[open].cutId ? () => (s.removeCut(segs[open].cutId!), setOpen(null)) : undefined}
          onRemoved={(r) => s.setRemoved(segs[open].cutId, r)}
          templates={s.templates.map((x) => ({ id: x.id, name: name(x.id) }))}
        />
      )}
    </div>
  );
}

function SegmentPopover(props: {
  seg: Segment;
  left: number;
  templates: { id: string; name: string }[];
  onTemplate: (id: string) => void;
  onZoom: (z: Zoom | undefined) => void;
  onDelete?: () => void;
  onRemoved: (removed: boolean) => void;
}) {
  const t = useT();
  const { seg } = props;
  const role = seg.zoom?.role ?? "none";
  return (
    <div className="popover seg-popover" style={{ left: `${props.left}%`, right: "auto", top: "auto", bottom: "calc(100% + 8px)" }}>
      <h4>{t("cuts.segment")}</h4>
      <label className="inline remove-toggle">
        <input type="checkbox" checked={!!seg.removed} onChange={(e) => props.onRemoved(e.target.checked)} />
        {t("cuts.remove")}
      </label>
      {!seg.removed && (<>
      <label className="insp-field">
        <span>{t("cuts.template")}</span>
        <select value={seg.templateId} onChange={(e) => props.onTemplate(e.target.value)}>
          {props.templates.map((x) => (
            <option key={x.id} value={x.id}>{x.name}</option>
          ))}
        </select>
      </label>
      <div className="insp-field">
        <span>{t("cuts.zoom")}</span>
        <div className="segmented">
          {(["none", "camera", "gameplay"] as const).map((r) => (
            <button
              key={r}
              className={role === r ? "on" : ""}
              onClick={() => props.onZoom(r === "none" ? undefined : { role: r as SourceRole, factor: seg.zoom?.factor ?? 1.4 })}
            >
              {r === "none" ? t("cuts.noZoom") : t(`roles.${r}`)}
            </button>
          ))}
        </div>
      </div>
      {seg.zoom && (
        <div className="insp-field">
          <span>{t("cuts.zoomAmount")}</span>
          <div className="inline">
            <input type="range" min={1.1} max={2.5} step={0.1} value={seg.zoom.factor} onChange={(e) => props.onZoom({ ...seg.zoom!, factor: Number(e.target.value) })} />
            <b className="num">{seg.zoom.factor.toFixed(1)}×</b>
          </div>
        </div>
      )}
      <small className="muted">{t("cuts.zoomHint")}</small>
      </>)}
      {props.onDelete && <button className="small danger-ghost" onClick={props.onDelete}>🗑 {t("cuts.delete")}</button>}
    </div>
  );
}
