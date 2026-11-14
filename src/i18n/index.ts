/**
 * i18n mínimo y tipado.
 *
 * Para agregar un idioma: copia `locales/en.json` como `locales/<código>.json` (ej. `pt.json`),
 * traduce los valores y cambia `_meta`. Se detecta solo; no hay que tocar código.
 * `es.json` es la referencia: si falta una clave en otro idioma se usa la española.
 */
import { create } from "zustand";
import es from "./locales/es.json";

export type Messages = typeof es;

/** Rutas "a.b.c" de todas las hojas string del archivo de referencia. */
type Paths<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Paths<T[K], `${P}${K}.`>;
}[keyof T & string];
export type TKey = Exclude<Paths<Messages>, `_meta.${string}`>;

const modules = import.meta.glob<{ default: Messages }>("./locales/*.json", { eager: true });

export interface Locale {
  code: string;
  name: string;
  flag: string;
  messages: Messages;
}

export const LOCALES: Locale[] = Object.entries(modules)
  .map(([path, mod]) => {
    const code = path.match(/([\w-]+)\.json$/)![1];
    return { code, name: mod.default._meta.name, flag: mod.default._meta.flag, messages: mod.default };
  })
  .sort((a, b) => a.name.localeCompare(b.name));

const FALLBACK = "es";
const STORAGE_KEY = "kakera.lang";

function initialLang(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && LOCALES.some((l) => l.code === saved)) return saved;
  } catch {
    /* almacenamiento no disponible */
  }
  const nav = (navigator.language || FALLBACK).slice(0, 2).toLowerCase();
  return LOCALES.some((l) => l.code === nav) ? nav : FALLBACK;
}

function lookup(messages: unknown, key: string): string | undefined {
  const v = key.split(".").reduce<any>((o, k) => (o == null ? o : o[k]), messages);
  return typeof v === "string" ? v : undefined;
}

export function translate(lang: string, key: string, vars?: Record<string, string | number>): string {
  const msgs = LOCALES.find((l) => l.code === lang)?.messages;
  let s = lookup(msgs, key) ?? lookup(es, key) ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

interface I18nState {
  lang: string;
  setLang: (lang: string) => void;
}

export const useI18n = create<I18nState>((set) => ({
  lang: initialLang(),
  setLang: (lang) => {
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      /* ignorar */
    }
    document.documentElement.lang = lang;
    set({ lang });
  },
}));

/** Hook de traducción. Re-renderiza al cambiar de idioma. */
export function useT() {
  const lang = useI18n((s) => s.lang);
  return (key: TKey, vars?: Record<string, string | number>) => translate(lang, key, vars);
}

/** Traduce una clave dinámica (ej. errores del backend o plantillas) con texto alternativo. */
export function useTDynamic() {
  const lang = useI18n((s) => s.lang);
  return (key: string, fallback: string, vars?: Record<string, string | number>) => {
    const s = translate(lang, key, vars);
    return s === key ? fallback : s;
  };
}
