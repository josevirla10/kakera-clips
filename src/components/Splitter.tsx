/**
 * Borde arrastrable entre paneles. Informa del tamaño nuevo (px) mientras se arrastra;
 * doble clic = volver al tamaño automático.
 */
export function Splitter({
  axis,
  current,
  min,
  max,
  invert = false,
  onChange,
  onReset,
  title,
}: {
  /** "x" = borde vertical (cambia anchos) · "y" = borde horizontal (cambia altos). */
  axis: "x" | "y";
  /** Tamaño actual del panel en px (medido al empezar a arrastrar). */
  current: () => number;
  min: number;
  max: () => number;
  /** true si el panel está al otro lado (crece al arrastrar hacia la izquierda / arriba). */
  invert?: boolean;
  onChange: (px: number) => void;
  onReset: () => void;
  title?: string;
}) {
  const start = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const origin = axis === "x" ? e.clientX : e.clientY;
    const base = current();
    const move = (ev: PointerEvent) => {
      const d = (axis === "x" ? ev.clientX : ev.clientY) - origin;
      onChange(Math.round(Math.min(max(), Math.max(min, base + (invert ? -d : d)))));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.classList.remove("resizing-x", "resizing-y");
    };
    document.body.classList.add(axis === "x" ? "resizing-x" : "resizing-y");
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return <div className={`splitter splitter-${axis}`} onPointerDown={start} onDoubleClick={onReset} title={title} role="separator" />;
}
