/**
 * Descarga FFmpeg (build "gpl-shared" de BtbN/FFmpeg-Builds) a src-tauri/binaries/
 * para incluirlo en la app. Corre antes de `tauri dev` y `tauri build`; si ya está, no hace nada.
 *
 * "shared" = ffmpeg.exe y ffprobe.exe pequeños que comparten las mismas DLL (mucho menos peso
 * que dos ejecutables estáticos de ~200 MB cada uno).
 *
 * Licencia: build GPL (incluye libx264). Se copia su LICENSE junto a los binarios.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DEST = join(ROOT, "src-tauri", "binaries");
const NEEDED = ["ffmpeg.exe", "ffprobe.exe"];
const REPO = "BtbN/FFmpeg-Builds";

if (NEEDED.every((f) => existsSync(join(DEST, f)))) {
  console.log("[ffmpeg] ya está en src-tauri/binaries");
  process.exit(0);
}

const headers = { "User-Agent": "kakera-clips-build", Accept: "application/vnd.github+json" };
const release = await (await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers })).json();
if (!release.assets) throw new Error(`[ffmpeg] no se pudo leer la release de ${REPO}: ${JSON.stringify(release).slice(0, 200)}`);

// La versión estable más alta: ffmpeg-nX.Y-latest-win64-gpl-shared-X.Y.zip
const candidates = release.assets
  .map((a) => ({ a, m: a.name.match(/^ffmpeg-n(\d+)\.(\d+)-latest-win64-gpl-shared-[\d.]+\.zip$/) }))
  .filter((x) => x.m)
  .sort((x, y) => Number(y.m[1]) - Number(x.m[1]) || Number(y.m[2]) - Number(x.m[2]));
if (!candidates.length) throw new Error("[ffmpeg] no se encontró una build win64-gpl-shared estable");
const asset = candidates[0].a;

const work = mkdtempSync(join(tmpdir(), "kakera-ffmpeg-"));
try {
  const zip = join(work, asset.name);
  console.log(`[ffmpeg] descargando ${asset.name} (${(asset.size / 1e6).toFixed(0)} MB)…`);
  const res = await fetch(asset.browser_download_url, { headers: { "User-Agent": headers["User-Agent"] } });
  if (!res.ok) throw new Error(`[ffmpeg] descarga fallida: HTTP ${res.status}`);
  writeFileSync(zip, Buffer.from(await res.arrayBuffer()));

  // Extraer en su propia carpeta (tar de Windows entiende zip)
  const out = join(work, "x");
  mkdirSync(out);
  execFileSync("tar", ["-xf", zip, "-C", out]);
  const top = readdirSync(out).map((d) => join(out, d)).find((d) => statSync(d).isDirectory());
  const bin = join(top, "bin");

  rmSync(DEST, { recursive: true, force: true });
  mkdirSync(DEST, { recursive: true });
  let total = 0;
  for (const f of readdirSync(bin)) {
    if (f === "ffplay.exe" || !/\.(exe|dll)$/i.test(f)) continue; // ffplay no hace falta
    copyFileSync(join(bin, f), join(DEST, f));
    total += statSync(join(DEST, f)).size;
  }
  for (const lic of ["LICENSE.txt", "LICENSE"]) {
    if (existsSync(join(top, lic))) copyFileSync(join(top, lic), join(DEST, "FFMPEG-LICENSE.txt"));
  }
  writeFileSync(join(DEST, "FFMPEG-SOURCE.txt"), `FFmpeg build: ${asset.name}\nOrigen: https://github.com/${REPO}/releases/tag/${release.tag_name}\nCódigo fuente de FFmpeg: https://ffmpeg.org/download.html\n`);
  for (const f of NEEDED) if (!existsSync(join(DEST, f))) throw new Error(`[ffmpeg] falta ${f} en la build`);
  console.log(`[ffmpeg] listo: ${(total / 1e6).toFixed(0)} MB en src-tauri/binaries`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
