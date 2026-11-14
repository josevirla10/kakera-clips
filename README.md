# Kakera Clips

Editor de escritorio para Windows que convierte tus streams en clips verticales 9:16 para TikTok, YouTube Shorts e Instagram Reels, combinando cámara y gameplay con plantillas.

## Características
- Plantillas de cámara + gameplay: Split clásico, Cam flotante, Fondo blur, Reacción y 50/50
- Editor de recortes sobre el video original: rueda para hacer zoom, proporción de la plantilla, imán y aviso de baja calidad
- Vista previa 9:16 en vivo, idéntica al render final, con zonas seguras de cada plataforma
- Exportación con FFmpeg y aceleración por GPU (NVENC, AMF, QuickSync) o CPU
- Multidioma (español e inglés) y configuración persistente

## Requisitos
- Windows 10/11
- [Node.js](https://nodejs.org) 20+ y [Rust](https://rustup.rs)
- [FFmpeg](https://ffmpeg.org) en el PATH (o configurado en Ajustes → Avanzado)

## Desarrollo
```bash
npm install
npm run tauri dev   # app de escritorio
npm test            # pruebas (incluye render real con FFmpeg)
npm run tauri build # instalador
```

## Agregar un idioma
Copia `src/i18n/locales/en.json` como `src/i18n/locales/<código>.json`, traduce los textos y cambia `_meta`. Se detecta automáticamente.

## Stack
Tauri 2 · React 19 · TypeScript · Zustand · Zod · FFmpeg
