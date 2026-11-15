import { useEffect } from "react";
import { create } from "zustand";
import { useT, type TKey } from "../i18n";
import { useSettings } from "../settings";

export const useShortcuts = create<{ open: boolean; set: (open: boolean) => void }>((set) => ({ open: false, set: (open) => set({ open }) }));

/** Atajos agrupados: [teclas, descripción]. */
const GROUPS: { title: TKey; items: [string, TKey][] }[] = [
  {
    title: "keys.groupPlayback",
    items: [
      ["@k_space", "keys.playPause"],
      ["← / →", "keys.seek1"],
      ["Shift + ← / →", "keys.seek5"],
      ["I", "keys.markIn"],
      ["O", "keys.markOut"],
    ],
  },
  {
    title: "keys.groupTimeline",
    items: [
      ["@k_wheel", "keys.tlZoom"],
      ["@k_shiftWheel", "keys.tlPan"],
      ["@k_wheelClip", "keys.tlClipLen"],
      ["@k_dblClip", "keys.tlPlayClip"],
      ["@k_altEdge", "keys.tlNoSnap"],
    ],
  },
  {
    title: "keys.groupCrop",
    items: [
      ["@k_wheel", "keys.cropWheel"],
      ["@k_shiftDrag", "keys.cropFree"],
      ["@k_altMove", "keys.noSnap"],
      ["@k_arrows", "keys.nudge"],
      ["@k_dbl", "keys.cropFit"],
      ["Esc", "keys.deselect"],
    ],
  },
  {
    title: "keys.groupLayout",
    items: [
      ["Ctrl + Z / Ctrl + Y", "keys.undoRedo"],
      ["@k_arrows10", "keys.nudge"],
      ["@k_del", "keys.deleteLayer"],
      ["@k_shiftHandle", "keys.keepRatio"],
      ["@k_altDrag", "keys.noSnap"],
      ["Esc", "keys.deselect"],
    ],
  },
  {
    title: "keys.groupGeneral",
    items: [
      ["Ctrl + S", "keys.saveProject"],
      ["Ctrl + Shift + S", "keys.saveProjectAs"],
      ["Ctrl + O", "keys.openProject"],
      ["Ctrl + ,", "keys.settings"],
      ["Ctrl + + / − / 0", "keys.uiScale"],
      ["?", "keys.help"],
    ],
  },
];

/** Ventana con todos los atajos de teclado (tecla ? o botón de la barra superior). */
export function ShortcutsModal() {
  const t = useT();
  const { open, set } = useShortcuts();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "?" && !useSettings.getState().open) {
        e.preventDefault();
        set(!useShortcuts.getState().open);
      } else if (e.key === "Escape" && useShortcuts.getState().open) {
        e.stopImmediatePropagation();
        set(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [set]);

  if (!open) return null;
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && set(false)}>
      <div className="modal shortcuts-modal" role="dialog" aria-modal aria-label={t("keys.title")}>
        <div className="shortcuts-head">
          <h2>{t("keys.title")}</h2>
          <button className="close" onClick={() => set(false)} title={t("settings.close")}>✕</button>
        </div>
        <div className="shortcuts-grid">
          {GROUPS.map((g) => (
            <section key={g.title}>
              <h4>{t(g.title)}</h4>
              <ul>
                {g.items.map(([keys, desc]) => (
                  <li key={keys + desc}>
                    <span>{t(desc)}</span>
                    <kbd>{keys.startsWith("@") ? t(`keys.${keys.slice(1)}` as TKey) : keys}</kbd>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
