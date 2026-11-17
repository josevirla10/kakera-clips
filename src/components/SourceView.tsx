import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { drawRect, moveRect, resizeRect, zoomRect, type CropCtx, type Guides, type Handle } from "../core/crop";
import { coverSource, roleAspect, slotPx, sourcePx, upscaleFactor } from "../core/geometry";
import type { NormRect, SourceRole } from "../core/template/types";
import { useT } from "../i18n";
import { useSettings } from "../settings";
import { createProxyForCurrent, useProxy } from "../proxy";
import { segmentsOf, useApp, useTemplate } from "../store";
import { skipRemoved } from "../core/segments";

const ROLE_COLOR: Record<SourceRole, string> = { camera: "var(--cam)", gameplay: "var(--game)" };
const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const NO_GUIDES: Guides = { x: [], y: [] };

/** Video original con los recortes de origen editables encima. */
export function SourceView() {
  const t = useT();
  const { videoSrc, info, crops, setCrop, set, inPoint, outPoint, selectedRole } = useApp();
  const { aspectLock, snap, wheelSensitivity } = useSettings((s) => s.settings.editor);
  const template = useTemplate();
  const wrapRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [box, setBox] = useState({ x: 0, y: 0, w: 0, h: 0 });
  const [guides, setGuides] = useState<Guides>(NO_GUIDES);
  const [dragging, setDragging] = useState<SourceRole | null>(null);
  const roles = [...new Set(template.slots.map((s) => s.role))];
  // Orden de apilado: el recorte más pequeño siempre encima (si no, un gameplay a pantalla
  // completa tapa a la cámara y no se puede tocar).
  const byArea = [...roles].sort((a, b) => crops[b].w * crops[b].h - crops[a].w * crops[a].h);
  const active = selectedRole && roles.includes(selectedRole) ? selectedRole : null;

  const ctxFor = (role: SourceRole, invert = false): CropCtx => {
    const locked = aspectLock[role] !== invert;
    return { vw: info!.width, vh: info!.height, aspect: locked ? roleAspect(template, role) : undefined };
  };

  // Rectángulo visible del video dentro del contenedor (object-fit: contain)
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el || !info) return;
    const update = () => {
      const s = Math.min(el.clientWidth / info.width, el.clientHeight / info.height);
      const w = info.width * s;
      const h = info.height * s;
      setBox({ x: (el.clientWidth - w) / 2, y: (el.clientHeight - h) / 2, w, h });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [info]);

  useEffect(() => {
    set({ videoEl: videoRef.current });
    return () => set({ videoEl: null });
  }, [videoSrc, set]);

  // Sincroniza el tiempo y repite dentro de entrada/salida
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    let raf = 0;
    const tick = () => {
      if (!v.paused && v.currentTime >= outPoint) v.currentTime = inPoint;
      // Saltar los tramos quitados al reproducir (si no queda nada, vuelve al inicio)
      const app = useApp.getState();
      // (mientras busca no se salta otra vez, o se encadenan saltos y el video no avanza)
      if (!v.paused && !v.seeking && (app.cuts.length || app.baseRemoved)) {
        const segs = segmentsOf(app);
        const to = skipRemoved(segs, v.currentTime);
        if (to === null) {
          const first = segs.find((x) => !x.removed);
          if (first) v.currentTime = first.start;
          else v.pause();
        } else if (to !== v.currentTime) v.currentTime = to;
      }
      set({ currentTime: v.currentTime });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inPoint, outPoint, set, videoSrc]);

  // Rueda del ratón: zoom del recorte bajo el cursor (o del seleccionado)
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer || !info) return;
    const onWheel = (e: WheelEvent) => {
      const r = layer.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width;
      const py = (e.clientY - r.top) / r.height;
      const { crops, selectedRole } = useApp.getState();
      // El más pequeño que contenga el cursor (el que se ve encima)
      const hit = roles
        .filter((role) => {
          const c = crops[role];
          return px >= c.x && px <= c.x + c.w && py >= c.y && py <= c.y + c.h;
        })
        .sort((a, b) => crops[a].w * crops[a].h - crops[b].w * crops[b].h)[0];
      const role = hit ?? (selectedRole && roles.includes(selectedRole) ? selectedRole : null);
      if (!role) return;
      e.preventDefault();
      // Rueda hacia arriba (deltaY < 0) = agrandar la selección
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.004 : 0.0015) * wheelSensitivity);
      setCrop(role, zoomRect(crops[role], factor, px, py));
      set({ selectedRole: role });
    };
    layer.addEventListener("wheel", onWheel, { passive: false });
    return () => layer.removeEventListener("wheel", onWheel);
  });

  // Teclado: flechas mueven el recorte seleccionado, Esc deselecciona
  useEffect(() => {
    if (!active || !info) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "SELECT" || useSettings.getState().open) return;
      // En modo diseño con un espacio seleccionado, las teclas son del editor de diseño
      if (useApp.getState().editMode && useApp.getState().selectedLayer) return;
      if (e.key === "Escape") return set({ selectedRole: null });
      const step = (e.shiftKey ? 10 : 1) / info.width;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (!d) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setCrop(active, moveRect(useApp.getState().crops[active], d[0], d[1], false).rect);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active, info, set, setCrop]);

  /** Arrastre genérico con listeners en window (no se pierde si el ratón sale del recuadro). */
  const drag = (e: React.PointerEvent, onMove: (dx: number, dy: number, ev: PointerEvent) => void) => {
    e.preventDefault();
    e.stopPropagation();
    const ox = e.clientX;
    const oy = e.clientY;
    const move = (ev: PointerEvent) => onMove((ev.clientX - ox) / box.w, (ev.clientY - oy) / box.h, ev);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setGuides(NO_GUIDES);
      setDragging(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const startCropDrag = (role: SourceRole, handle: Handle) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const start = crops[role];
    set({ selectedRole: role });
    setDragging(role);
    drag(e, (dx, dy, ev) => {
      if (handle === "move") {
        const res = moveRect(start, dx, dy, snap !== ev.altKey);
        setGuides(res.guides);
        setCrop(role, res.rect);
      } else {
        setCrop(role, resizeRect(start, handle, dx, dy, ctxFor(role, ev.shiftKey)));
      }
    });
  };

  // Arrastrar en una zona vacía dibuja un recorte nuevo para el rol seleccionado
  const startDraw = (e: React.PointerEvent) => {
    if (e.button !== 0 || !info) return;
    const role = active ?? roles[0];
    const r = layerRef.current!.getBoundingClientRect();
    const x0 = (e.clientX - r.left) / r.width;
    const y0 = (e.clientY - r.top) / r.height;
    set({ selectedRole: role });
    setDragging(role);
    let moved = false;
    drag(e, (dx, dy, ev) => {
      if (!moved && Math.hypot(dx * box.w, dy * box.h) < 6) return;
      moved = true;
      setCrop(role, drawRect(x0, y0, x0 + dx, y0 + dy, ctxFor(role, ev.shiftKey)));
    });
  };

  if (!videoSrc || !info) return <EmptyState />;

  return (
    <div className="source-wrap">
      <CropToolbar roles={roles} active={active} />
      <div className="source" ref={wrapRef}>
        <video
          ref={videoRef}
          src={videoSrc}
          onPlay={() => set({ playing: true })}
          onPause={() => set({ playing: false })}
          onError={() => createProxyForCurrent()}
        />
        <ProxyOverlay />
        <div
          className="crop-layer"
          ref={layerRef}
          style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
          onPointerDown={startDraw}
        >
          <DimMask rects={roles.map((r) => crops[r])} />
          {roles.map((role) => (
            <CropBox
              key={role}
              role={role}
              rect={crops[role]}
              selected={role === active}
              z={2 + byArea.indexOf(role)}
              dragging={dragging === role}
              onDown={startCropDrag}
              onDoubleClick={() => useApp.getState().fitCrop(role)}
              label={`${t(`roles.${role}`)} · ${Math.round(crops[role].w * info.width)}×${Math.round(crops[role].h * info.height)}`}
              hidden={hiddenArea(role)}
              hiddenLabel={t("crop.hiddenArea")}
            />
          ))}
          {guides.x.map((g) => <div key={`gx${g}`} className="guide v" style={{ left: `${g * 100}%` }} />)}
          {guides.y.map((g) => <div key={`gy${g}`} className="guide h" style={{ top: `${g * 100}%` }} />)}
        </div>
      </div>
    </div>
  );

  /** Parte visible del recorte en modo "cover", relativa al recorte (0–1). */
  function hiddenArea(role: SourceRole): NormRect | null {
    const slot = template.slots.find((s) => s.role === role);
    if (!slot || slot.fit !== "cover" || !info) return null;
    const src = sourcePx(crops[role], info.width, info.height);
    const px = slotPx(template, slot);
    const vis = coverSource(src, px.w, px.h);
    if (vis.w / src.w > 0.995 && vis.h / src.h > 0.995) return null;
    return { x: (vis.x - src.x) / src.w, y: (vis.y - src.y) / src.h, w: vis.w / src.w, h: vis.h / src.h };
  }
}

function CropBox(props: {
  role: SourceRole;
  rect: NormRect;
  selected: boolean;
  dragging: boolean;
  z: number;
  label: string;
  hidden: NormRect | null;
  hiddenLabel: string;
  onDown: (role: SourceRole, h: Handle) => (e: React.PointerEvent) => void;
  onDoubleClick: () => void;
}) {
  const { role, rect: c, selected, dragging, hidden } = props;
  const color = ROLE_COLOR[role];
  return (
    <div
      className={`crop ${selected ? "selected" : ""} ${dragging ? "dragging" : ""}`}
      style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%`, height: `${c.h * 100}%`, borderColor: color, zIndex: props.z }}
      onPointerDown={props.onDown(role, "move")}
      onDoubleClick={props.onDoubleClick}
    >
      {hidden && (
        <div className="crop-clip">
          <div className="cover-visible" style={{ left: `${hidden.x * 100}%`, top: `${hidden.y * 100}%`, width: `${hidden.w * 100}%`, height: `${hidden.h * 100}%` }} />
          <span className="hidden-label">{props.hiddenLabel}</span>
        </div>
      )}
      {dragging && <div className="thirds" />}
      <span className="crop-label" style={{ background: color }}>{props.label}</span>
      {HANDLES.map((h) => (
        <i key={h} className={`handle ${h}`} style={{ background: color }} onPointerDown={props.onDown(role, h)} />
      ))}
    </div>
  );
}

/** Oscurece todo lo que queda fuera de los recortes. */
function DimMask({ rects }: { rects: NormRect[] }) {
  const holes = rects.map((r) => `M${r.x} ${r.y}h${r.w}v${r.h}h${-r.w}z`).join("");
  return (
    <svg className="dim" viewBox="0 0 1 1" preserveAspectRatio="none">
      <path d={`M0 0H1V1H0z${holes}`} fillRule="evenodd" />
    </svg>
  );
}

function CropToolbar({ roles, active }: { roles: SourceRole[]; active: SourceRole | null }) {
  const t = useT();
  const { set, resetRole, fitCrop, crops, info, setCrop } = useApp();
  const [detecting, setDetecting] = useState<"idle" | "busy" | "none" | "ok" | "error">("idle");
  const [candidates, setCandidates] = useState<{ list: NormRect[]; i: number }>({ list: [], i: 0 });
  const useCandidate = (list: NormRect[], i: number) => {
    setCandidates({ list, i });
    setCrop("camera", list[i]);
    set({ selectedRole: "camera" });
  };
  const detect = async () => {
    setDetecting("busy");
    try {
      // MediaPipe se carga solo al usarlo (no retrasa el arranque de la app)
      const { detectCameraCandidates } = await import("../detect-camera");
      const list = await detectCameraCandidates();
      if (list.length) useCandidate(list, 0);
      else setCandidates({ list: [], i: 0 });
      setDetecting(list.length ? "ok" : "none");
    } catch (e) {
      console.error("detectar cámara", e);
      setDetecting("error");
    }
  };
  const aspectLock = useSettings((s) => s.settings.editor.aspectLock);
  const update = useSettings((s) => s.update);
  const template = useTemplate();
  const target = active ?? roles[0];
  const up = info ? upscaleFactor(template, target, crops[target], info.width, info.height) : 0;

  return (
    <div className="crop-toolbar">
      <div className="chips">
        {roles.map((r) => (
          <button
            key={r}
            className={`chip ${r === target ? "on" : ""}`}
            style={{ ["--c" as string]: ROLE_COLOR[r] }}
            onClick={() => set({ selectedRole: r })}
          >
            <i />
            {t(`roles.${r}`)}
          </button>
        ))}
      </div>
      <label className="toggle" title={t("crop.lockAspectTip")}>
        <input
          type="checkbox"
          checked={aspectLock[target]}
          onChange={(e) => {
            update("editor", { aspectLock: { ...aspectLock, [target]: e.target.checked } });
            if (e.target.checked) fitCrop(target);
          }}
        />
        {t("crop.lockAspect")}
      </label>
      {roles.includes("camera") && (
        <button className="small" onClick={detect} disabled={detecting === "busy" || !info} title={t("detect.tip")}>
          {detecting === "busy" ? t("detect.busy") : `🎯 ${t("detect.button")}`}
        </button>
      )}
      {detecting === "ok" && (
        <span className="badge ok-badge">
          {t("detect.found")}
          {candidates.list.length > 1 && ` (${candidates.i + 1}/${candidates.list.length})`}
        </span>
      )}
      {detecting === "ok" && candidates.list.length > 1 && (
        <button className="small" onClick={() => useCandidate(candidates.list, (candidates.i + 1) % candidates.list.length)} title={t("detect.nextTip")}>
          ↻ {t("detect.next")}
        </button>
      )}
      {detecting === "none" && <span className="badge warn">{t("detect.notFound")}</span>}
      {detecting === "error" && <span className="badge warn">{t("detect.error")}</span>}
      <button className="small" onClick={() => fitCrop(target)} title={t("crop.fitTip")}>{t("crop.fit")}</button>
      <button className="small" onClick={() => resetRole(target)} title={t("crop.resetTip")}>{t("crop.reset")}</button>
      {up > 1.5 && (
        <span className="badge warn" title={t("crop.upscaledTip")}>
          ⚠ {t("crop.upscaled", { factor: up.toFixed(1) })}
        </span>
      )}
      <span className="shortcuts">{t("crop.shortcuts")}</span>
    </div>
  );
}

/** Aviso mientras se crea la vista previa compatible (o si falló). */
function ProxyOverlay() {
  const t = useT();
  const { state, progress, error } = useProxy();
  if (state !== "creating" && state !== "failed") return null;
  return (
    <div className="proxy-overlay">
      {state === "creating" ? (
        <>
          <b>{t("proxy.creating")}</b>
          <small>{t("proxy.why")}</small>
          <div className="bar"><div style={{ width: `${progress * 100}%` }} /></div>
          <span>{Math.round(progress * 100)}%</span>
        </>
      ) : (
        <>
          <b>{t("proxy.failed")}</b>
          <small>{error}</small>
        </>
      )}
    </div>
  );
}

function EmptyState() {
  const t = useT();
  return (
    <div className="source empty">
      <div className="empty-card">
        <div className="empty-icon">▶</div>
        <h2>{t("empty.title")}</h2>
        <p>{t("empty.body")}</p>
      </div>
    </div>
  );
}
