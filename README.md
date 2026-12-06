<p align="center">
  <img src="docs/logo.png" alt="Kakera Clips" width="220">
</p>

<h1 align="center">Kakera Clips</h1>

<p align="center">
  Editor de escritorio para Windows que convierte tus streams en clips verticales 9:16<br>
  para TikTok, YouTube Shorts e Instagram Reels, combinando cámara y gameplay con plantillas.
</p>

<p align="center">
  <a href="https://github.com/josevirla10/kakera-clips/releases/latest"><b>⬇ Descargar para Windows</b></a>
</p>

## Descargar
1. Ve a [**Releases**](https://github.com/josevirla10/kakera-clips/releases/latest) y descarga `Kakera-Clips_x.x.x_x64-setup.exe`.
2. Ejecútalo e instala. FFmpeg ya viene incluido; no hace falta instalar nada más.

**Requisitos:** Windows 10 u 11 de 64 bits.

> Como la app no está firmada digitalmente, Windows SmartScreen puede mostrar "Windows protegió tu PC". Pulsa **Más información → Ejecutar de todas formas**.

## Cómo se usa
1. Abre un video de tu stream (MP4, MKV, MOV…).
2. Elige una plantilla y marca dónde están la cámara y el gameplay (o usa la detección automática).
3. Ajusta el tramo en la línea de tiempo y, si quieres, añade título, subtítulos o cortes.
4. Elige un preset (TikTok, Shorts, Reels…) y exporta.

Pulsa `?` dentro de la app para ver todos los atajos de teclado.

## Características
- **Plantillas de cámara + gameplay**: Split clásico, Cam flotante, Fondo blur, Reacción y 50/50
- **Editor de diseño**: mueve y redimensiona los espacios sobre el 9:16 con imán y guías, esquinas hasta círculo, bordes, fondo de color o desenfocado, capas, deshacer y rehacer
- **Tus propias plantillas**: duplica, renombra y elimina; las de fábrica se pueden editar y restablecer con ↺
- **Memoria por plantilla**: cada una recuerda dónde marcaste la cámara y el gameplay, también al cerrar la app
- **Editor de recortes** sobre el video original: rueda para agrandar o reducir, proporción de la plantilla, imán y aviso de baja calidad
- **Línea de tiempo** con el clip editable: arrastrar, recortar los bordes, zoom y mini-mapa para VODs largos
- **Vista previa 9:16 en vivo**, idéntica al render final, con zonas seguras de cada plataforma
- **Presets de exportación** (Calidad máxima, TikTok, Shorts, Reels, Ligero ≤10 MB) y **cola** para exportar varios clips o destinos de una vez
- Exportación con FFmpeg y aceleración por GPU (NVENC, AMF, QuickSync) o CPU
- **Textos y brand kit**: títulos con `{title}`, tu `@usuario`, logos y marcas de agua; plantillas compartibles `.kclip`
- **Banners de redes sociales** (Twitch, TikTok, YouTube, Instagram, Kick, X, Discord, Facebook) con tus usuarios
- **Subtítulos automáticos** con Whisper, en tu PC, gratis y sin internet: karaoke, palabra a palabra o frases, con editor de transcripción
- **Cortes y zoom**: cambia de plantilla a mitad del clip y añade zoom de énfasis animado sobre la cámara o el gameplay
- **Quitar partes y silencios**: elimina tramos del clip a mano o quita los silencios automáticamente usando la transcripción
- **Detección automática de la cámara** (MediaPipe) y vista previa automática para MKV/HEVC
- **Momentos destacados**: analiza el audio del VOD y marca los picos (gritos, risas) para clipearlos al instante
- **Proyectos**: guarda y reabre clips a medias (`.kproj`), recientes y "continuar donde lo dejaste"
- Preset **YouTube Shorts 1440p** para streams de 1440p o más
- **Interfaz ajustable**: paneles redimensionables, tamaño de la interfaz (Ctrl +/−), vista previa ligera para equipos modestos y ventana de atajos de teclado
- **Multidioma** (español e inglés) y **temas** (claros y oscuros, o automático según Windows)

## Desarrollo

### Requisitos
- Windows 10/11
- [Node.js](https://nodejs.org) 20+ y [Rust](https://rustup.rs)
- [FFmpeg](https://ffmpeg.org) en el PATH para el modo desarrollo (el instalador ya lo incluye)

### Comandos
```bash
npm install
npm run tauri dev     # app de escritorio
npm test              # pruebas (incluye render real con FFmpeg)
```

### Compilar el instalador
```bash
npm run build:app     # genera el instalador en src-tauri/target/release/bundle/nsis/
```
Descarga automáticamente FFmpeg (build oficial *gpl-shared* de [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds)) a `src-tauri/binaries/` y lo incluye en el instalador. Esa carpeta no se sube al repositorio. Para descargarlo sin compilar: `npm run prepare:ffmpeg`.

FFmpeg se distribuye bajo licencia GPL; su licencia y el enlace al código fuente van incluidos junto a los binarios.

### Agregar un idioma
Copia `src/i18n/locales/en.json` como `src/i18n/locales/<código>.json`, traduce los textos y cambia `_meta`. Se detecta automáticamente.

### Agregar un tema
Copia cualquier archivo de `src/themes/` con otro nombre, cambia `_meta.name` y los colores. Se detecta automáticamente.

## Stack
Tauri 2 · React 19 · TypeScript · Zustand · Zod · FFmpeg

## Privacidad y aviso legal
- **Todo funciona en tu PC.** Kakera Clips no tiene cuentas ni telemetría, y no envía tus videos ni tus datos a ningún servidor.
- **No se conecta a ninguna plataforma.** No descarga contenido de Twitch, YouTube, TikTok ni de ningún otro sitio, y no publica nada por ti: solo trabaja con archivos que ya tienes en tu equipo. Subir los clips es cosa tuya.
- **Única conexión a internet:** la descarga opcional del motor y los modelos de subtítulos ([whisper.cpp](https://github.com/ggml-org/whisper.cpp) desde GitHub y [Hugging Face](https://huggingface.co/ggerganov/whisper.cpp)), y solo cuando tú la pides.
- **Cada usuario es responsable de lo que hace con la app.** Asegúrate de tener derecho a usar y publicar el contenido que editas (videos, música, imágenes, logos) y de cumplir las normas de cada plataforma. Kakera Labs no se hace responsable del uso que se le dé.
- La app se ofrece **"tal cual", sin garantías** de ningún tipo (ver [LICENSE](LICENSE)).

## Licencia
[GPL-3.0](LICENSE) © 2026 Kakera Labs.

Kakera Clips es software libre y gratuito: puedes usarlo para lo que quieras (también para clips que monetizas), estudiarlo, modificarlo y compartirlo. Si distribuyes la app o una versión modificada, debes mantener los créditos y el aviso de copyright, publicar el código fuente completo y hacerlo bajo esta misma licencia.

## Créditos
Kakera Clips usa estos proyectos de terceros, cada uno con su propia licencia:

| Proyecto | Uso | Licencia |
|---|---|---|
| [FFmpeg](https://ffmpeg.org) | Render y análisis de video (incluido en el instalador) | GPL |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) y modelos [Whisper](https://github.com/openai/whisper) | Subtítulos automáticos (se descargan desde la app) | MIT |
| [MediaPipe](https://github.com/google-ai-edge/mediapipe) (modelo BlazeFace) | Detección de la cámara | Apache 2.0 |
| [Simple Icons](https://simpleicons.org) | Iconos de redes sociales | CC0 |
| Montserrat, Poppins, Bebas Neue, Anton, Luckiest Guy (vía [Fontsource](https://fontsource.org)) | Fuentes de los textos | SIL Open Font License 1.1 |
| [Tauri](https://tauri.app), [React](https://react.dev), [Zustand](https://github.com/pmndrs/zustand), [Zod](https://zod.dev) | Base de la app | MIT / Apache 2.0 |

Los nombres y logos de las plataformas (Twitch, TikTok, YouTube, etc.) son marcas de sus respectivos dueños; la app no está afiliada a ninguna de ellas.
