/**
 * Temas de la interfaz.
 *
 * Para agregar un tema: copia cualquier `.json` de esta carpeta con otro nombre (ej. `oceano.json`),
 * cambia `_meta.name` y los colores. Se detecta solo; no hay que tocar código.
 * `medianoche.json` es la referencia: todos los temas deben tener sus mismas claves de color.
 * Cada color se publica como variable CSS `--<clave>`.
 */
import reference from "./medianoche.json";

export type ColorKey = keyof typeof reference.colors;

export interface ThemeFile {
  _meta: { name: Record<string, string>; mode: "light" | "dark"; order?: number };
  /** `accent-gradient` es opcional (fondo de los botones principales). */
  colors: Record<ColorKey, string> & { "accent-gradient"?: string };
}

export interface Theme extends ThemeFile {
  id: string;
}

export const DEFAULT_THEME = "medianoche";
export const LIGHT_THEME = "claro";
/** Valor especial: sigue el modo claro/oscuro de Windows. */
export const AUTO_THEME = "auto";

const modules = import.meta.glob<{ default: ThemeFile }>("./*.json", { eager: true });

export const THEMES: Theme[] = Object.entries(modules)
  .map(([path, mod]) => ({ id: path.match(/([\w-]+)\.json$/)![1], ...mod.default }))
  .sort((a, b) => (a._meta.order ?? 99) - (b._meta.order ?? 99) || a.id.localeCompare(b.id));

export const REQUIRED_COLORS = Object.keys(reference.colors) as ColorKey[];

/** Nombre del tema en el idioma pedido (con respaldo a inglés, español o el id). */
export function themeName(t: Theme, lang: string): string {
  return t._meta.name[lang] ?? t._meta.name.en ?? t._meta.name.es ?? t.id;
}

const systemPrefersLight = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: light)").matches;

/** Resuelve "auto" y ids inexistentes a un tema real. */
export function resolveTheme(id: string): Theme {
  const wanted = id === AUTO_THEME ? (systemPrefersLight() ? LIGHT_THEME : DEFAULT_THEME) : id;
  return THEMES.find((t) => t.id === wanted) ?? THEMES.find((t) => t.id === DEFAULT_THEME) ?? THEMES[0];
}

export function applyTheme(id: string) {
  const t = resolveTheme(id);
  const root = document.documentElement;
  for (const key of REQUIRED_COLORS) root.style.setProperty(`--${key}`, t.colors[key]);
  if (t.colors["accent-gradient"]) root.style.setProperty("--accent-gradient", t.colors["accent-gradient"]);
  else root.style.removeProperty("--accent-gradient");
  root.style.colorScheme = t._meta.mode;
  root.dataset.theme = t.id;
  try {
    localStorage.setItem(CACHE_KEY, id);
  } catch {
    /* sin almacenamiento: solo habrá un parpadeo al arrancar */
  }
}

const CACHE_KEY = "kakera.theme";
/** Tema usado la última vez, para aplicarlo al instante antes de leer settings.json. */
export function cachedThemeId(): string {
  try {
    return localStorage.getItem(CACHE_KEY) ?? AUTO_THEME;
  } catch {
    return AUTO_THEME;
  }
}

let unwatch: (() => void) | null = null;
/** Con "auto", vuelve a aplicar el tema cuando Windows cambia entre claro y oscuro. */
export function watchSystemTheme(id: string) {
  unwatch?.();
  unwatch = null;
  if (id !== AUTO_THEME || typeof matchMedia !== "function") return;
  const mq = matchMedia("(prefers-color-scheme: light)");
  const onChange = () => applyTheme(AUTO_THEME);
  mq.addEventListener("change", onChange);
  unwatch = () => mq.removeEventListener("change", onChange);
}
