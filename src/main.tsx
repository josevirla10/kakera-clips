import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource/montserrat/400.css";
import "@fontsource/montserrat/700.css";
import "@fontsource/montserrat/900.css";
import "@fontsource/poppins/400.css";
import "@fontsource/poppins/700.css";
import "@fontsource/poppins/900.css";
import "@fontsource/bebas-neue/400.css";
import "@fontsource/anton/400.css";
import "@fontsource/luckiest-guy/400.css";
import App from "./App";
import { useI18n } from "./i18n";
import { applyTheme, cachedThemeId } from "./themes";

document.documentElement.lang = useI18n.getState().lang;
applyTheme(cachedThemeId());

/** ¿El elemento es un campo de texto editable (donde sí sirve copiar/pegar)? */
const isEditable = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && /^(text|search|number|url|email|)$/i.test((el as HTMLInputElement).type)));

// Sin el menú del navegador (Atrás, Actualizar, Imprimir, Inspeccionar...): esto es una app de escritorio.
// En los campos de texto se mantiene para copiar y pegar.
window.addEventListener("contextmenu", (e) => {
  if (!isEditable(e.target)) e.preventDefault();
});

// Atajos de navegador que no tienen sentido aquí: recargar (perdería el trabajo), imprimir,
// ver código fuente, buscar en la página y volver atrás. En desarrollo se deja recargar.
window.addEventListener(
  "keydown",
  (e) => {
    const k = e.key.toLowerCase();
    const reload = e.key === "F5" || (e.ctrlKey && k === "r");
    const browserOnly = (e.ctrlKey && (k === "p" || k === "u" || k === "f" || k === "g" || k === "j")) || (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) || e.key === "BrowserBack";
    if ((reload && import.meta.env.PROD) || browserOnly) e.preventDefault();
  },
  true,
);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
