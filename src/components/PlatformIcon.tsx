import { platform } from "../core/social";

/** Icono de una red social (Simple Icons, CC0). */
export function PlatformIcon({ id, size = 16, color }: { id: string; size?: number; color?: string }) {
  const p = platform(id);
  if (!p) return null;
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden style={{ flex: "none" }}>
      <path d={p.path} fill={color ?? (p.color === "#000000" ? "currentColor" : p.color)} />
    </svg>
  );
}
