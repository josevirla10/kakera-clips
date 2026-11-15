# Kakera Clips

App de escritorio para Windows (Tauri 2 + React/TS + FFmpeg) que convierte videos locales de stream en clips verticales 9:16 (cámara + gameplay) para TikTok / Shorts / Reels.

## Comandos
- `npm run tauri dev` — app de escritorio en desarrollo
- `npm test` — vitest (incluye render real con FFmpeg si está en el PATH)
- `npm run build` — tsc + vite
- `npm run build:app` — instalador NSIS con FFmpeg incluido (usa `src-tauri/tauri.bundle.conf.json`, que solo se aplica al empaquetar; `npm run tauri dev` usa el FFmpeg del PATH si `src-tauri/binaries/` no existe)
- `npm run prepare:ffmpeg` — descarga FFmpeg gpl-shared a `src-tauri/binaries/` (ignorado por git)

## Arquitectura
- **Plantilla = JSON con coordenadas normalizadas (0–1)** (`src/core/template/types.ts`, schema zod). Presets en `presets.ts`.
- **Fuente única de geometría**: `src/core/geometry.ts`. La vista previa (`src/core/preview/draw.ts`, canvas 2D) y el render (`src/core/render/ffmpeg.ts`, `filter_complex`) deben pasar SIEMPRE por estas funciones para que coincidan al píxel. Dimensiones pares (yuv420p).
- Esquinas redondeadas y bordes: el frontend genera PNGs (`renderAssetPng`) → `write_temp_file` → FFmpeg los usa con `alphamerge` / `overlay`. Evitar `geq` (lento).
- Fondo blur: reducir ×8 (`BLUR_DOWNSCALE`), `boxblur`, reescalar; el canvas imita lo mismo.
- Backend Rust (`src-tauri/src/ffmpeg.rs`): `probe_video`, `detect_encoders` (mini-encode real por encoder), `write_temp_file`, `render_clip` (eventos `render-progress` / `render-done`), `cancel_render`. FFmpeg se busca en: carpeta configurada → `binaries/` en los recursos de la app → PATH.
- Estado global: zustand (`src/store.ts`). Recortes de origen por rol (`camera` / `gameplay`).
- **Memoria por plantilla** (`src/core/template/memory.ts` + `store.ts`): cada plantilla recuerda sus recortes y la última plantilla usada, en `memory.json` (comandos `load_memory`/`save_memory`, aparte de `settings.json`). Las plantillas sin memoria parten de los recortes actuales (`seedCrops`). Toda edición de recortes pasa por `setCrop`/`fitCrop`/`resetRole`, que la registran; nunca escribir `crops` directamente con `set`. Nunca se guarda antes de leer (`memoryLoaded`).

- **Editor de recortes**: la matemática vive en `src/core/crop.ts` (puro, con tests): mover con imán, redimensionar con/sin proporción, zoom con rueda, dibujar, `fitAspect`. `SourceView.tsx` solo traduce eventos del ratón.
- **i18n** (`src/i18n/`): un JSON por idioma en `locales/`, autodetectado con `import.meta.glob`. `es.json` es la referencia y define el tipo `TKey`. `useT()` para claves fijas, `useTDynamic()` para claves calculadas con texto alternativo. Un test exige que todos los idiomas tengan las mismas claves y variables `{x}`.
- **Temas** (`src/themes/`): un JSON por tema autodetectado (como los idiomas). `medianoche.json` es la referencia de claves; cada color se publica como variable CSS `--<clave>` (`applyTheme`). `accent-gradient` es opcional. `"auto"` sigue el modo claro/oscuro de Windows. Un test valida claves y formato de color. Los nombres de los temas NO usan marcas (nada de "YouTube", "TikTok"...).
- **Biblioteca de plantillas** (`src/core/template/library.ts`): `templates.json` guarda `overrides` (diseños de fábrica editados, ↺ los borra) y `custom` (plantillas propias). `store.templates` siempre es `buildTemplates(library)`; toda edición pasa por `updateTemplate(t, historyKey)` (misma clave = un solo paso de deshacer). Historial `past`/`future` de la biblioteca completa.
- **Editor de diseño**: `LayoutEditor.tsx` (capa sobre el 9:16) + `Inspector.tsx` (panel). Matemática pura en `src/core/layout.ts` (imán a canvas y otros slots, redimensionar, reordenar, slots nuevos).
- **Exportación** (Fase 3): presets en `src/core/render/presets.ts` (resolución, tope de fps, bitrate con tope o tamaño objetivo, duración recomendada). Todo export pasa por la **cola** (`src/queue.ts`): cada trabajo guarda copia de plantilla/recortes/tramo, se renderiza de uno en uno y los eventos `render-progress`/`render-done` se aplican al trabajo en curso (listeners idempotentes por StrictMode). `unique_path` (Rust) evita pisar archivos.
- **Textos** (Fase 4): `TextLayer` en la plantilla (`texts`, siempre encima de los slots). Motor en `src/core/text.ts` (ajuste en líneas, auto-reducción, variables como `{title}`). La vista previa y la exportación usan el MISMO `drawTextLayer`: para exportar se genera un PNG por texto (asset `kind: "text"`) que FFmpeg superpone — no usar `drawtext`. Fuentes incluidas con `@fontsource` (lista en `FONTS`, importadas en `main.tsx`); `loadTextFont` antes de generar el PNG. El título del clip (`store.clipTitle`) viaja en `job.vars`.
- **Brand kit e imágenes** (Fase 4): `ImageLayer` en la plantilla (`images`, entre slots y textos). Las imágenes se importan reducidas a ≤1024 px PNG y se guardan como `assets/<sha256>.png` en la carpeta de datos (`src-tauri/src/assets.rs`: `save_asset`/`read_asset` con nombre validado). Se cargan desde bytes (Blob del mismo origen) para no contaminar el canvas (`src/core/images.ts`); exportación = PNG por capa como los textos. `settings.brand` = `{ handle, logos }`; `{handle}` es variable de texto.
- **.kclip** (`src/core/template/kclip.ts` + `src/kclip-actions.ts`): JSON con la plantilla y sus imágenes en base64; importar crea una plantilla propia con id nuevo (`addCustomTemplate`). Errores como códigos traducibles (`kclip.errors.*`).
- **Subtítulos** (whisper.cpp, local): `src-tauri/src/whisper.rs` descarga bajo demanda motor (CPU / CUDA 11.8, release fija b5454) y modelos (q5 de Hugging Face) a `whisper/` en la carpeta de datos — URLs fijas en Rust, la UI solo pide por id. `transcribe` extrae el audio del tramo con FFmpeg y corre `whisper-cli -ml 1 -sow -oj` (una palabra por segmento). Lógica pura en `src/core/captions.ts` (agrupar en frases, palabra activa, estados de exportación, corregir frase, lista ffconcat). Estilo en `template.captions` (zona movible `__captions` en el editor). Exportación: un PNG por estado (mismo `drawCaption` que la vista previa) + entrada `-f concat` superpuesta. Transcripción en `store.transcript` con tiempos ABSOLUTOS del video. Estado de descargas en `src/whisper.ts`.
- **Cortes y zoom** (Fase 5): `src/core/segments.ts` (tramos, curva de zoom `zoomAt` ≡ expresión `zoomExpr` de `zoompan`, listas concat de video). Estado en `store` (`cuts`, `baseTemplateId`, `baseZoom`; `segmentsOf`). Con cortes, la plantilla activa SIGUE al cabezal (suscripción en store) y elegir plantilla en la lista la asigna al tramo actual (`assignTemplate`). Exportación con tramos: cada tramo sin audio → unión `-c:v copy` + audio del original de una pieza (`renderSegments` en `queue.ts`, renders como promesas con `renderOnce`).
- **Detección de cámara**: `src/core/camdetect.ts` (puro: elegir la cara que se repite, recorte alrededor) + `src/detect-camera.ts` (MediaPipe Face Detector, Apache 2.0; wasm y modelo empaquetados, carga perezosa). Fotogramas vía comando Rust `grab_frame` (FFmpeg → PNG), no del `<video>`.
- **Proxy**: si el `<video>` falla al abrir el original, `make_proxy` (Rust) genera un MP4 540p para previsualizar (`src/proxy.ts`); la exportación siempre usa el original.
- **Sombras de slot**: `style.shadow` — se dibuja como sombra de un rectángulo fuera del lienzo (mismo código en vista previa y PNG de exportación); margen con `shadowPad`.
- **Shorts 1440p**: `scaleTemplate(t, k)` escala lienzo y tamaños en px; `presetScale` decide k. Resolución estándar: 1080×1920 (Ligero 720×1280). El usuario NO quiere formato horizontal ni YouTube normal.
- **Banners de redes**: `SocialLayer` en la plantilla (`socials`, entre imágenes y textos). `src/core/social.ts`: 8 plataformas (Twitch, TikTok, YouTube, Instagram, Kick, X, Discord, Facebook) con iconos de Simple Icons (CC0), estilos pill/brand/plain, fila o columna, auto-reducción. Usuarios en `settings.brand.socials`, pasados como `vars.socials`. Exportación = PNG por capa (asset `kind: "social"`).
- **Errores del backend**: Rust devuelve códigos (`codigo` o `codigo:detalle`), el frontend los traduce con `errors.<codigo>`.
- **Configuración** (`src/settings.ts`): zustand y `settings.json` en la carpeta de config de la app (comandos Rust `load_settings`/`save_settings`, escritura atómica). `mergeSettings` tolera archivos viejos. Las preferencias persistentes (proporción, imán, zonas seguras, encoder, fps, calidad, carpeta, patrón de nombre, carpeta de FFmpeg, idioma, tema) viven SOLO aquí, no en `store.ts`. Modal: `SettingsModal.tsx` (Ctrl+,).

## Hoja de ruta
F0 prueba técnica ✅ · F1 importar/timeline (básico ✅) · F2 editor de plantillas ✅ · F3 export/presets/cola ✅ · F4 textos/brand kit/.kclip ✅ · F5 detección de cámara, cortes de plantilla, zoom de énfasis, proxies, sombras ✅ · Subtítulos Whisper ✅ · Futuro: import Twitch, highlights.

## Convenciones
- Comentarios de código en español; la UI es multidioma (es/en).
- Todo texto visible va en `locales/es.json` y `en.json` (nunca texto fijo en componentes).
- En `App.css` no se usan colores fijos para la interfaz: siempre `var(--…)` del tema (solo lo que va encima del video puede ser fijo).
- Toda opción configurable nueva va en `Settings` + `DEFAULT_SETTINGS` y en una pestaña de `SettingsModal`.
- Cualquier nueva propiedad visual de plantilla se implementa en draw.ts Y ffmpeg.ts, con test en `ffmpeg.test.ts`.
