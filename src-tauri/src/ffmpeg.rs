//! Integración con FFmpeg / FFprobe: metadatos, detección de encoders y render con progreso.
//! Los errores se devuelven como códigos (`codigo` o `codigo:detalle`) que el frontend traduce.

use serde::Serialize;
use std::io::{BufRead, BufReader, Read};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

pub struct RenderState(pub Mutex<Option<Child>>);

/// Carpeta de FFmpeg elegida por el usuario en Configuración (None = automático).
pub struct FfmpegDir(pub Mutex<Option<PathBuf>>);

/// Orden de búsqueda: carpeta configurada → `binaries/` junto al ejecutable → PATH.
fn bin(app: &AppHandle, name: &str) -> PathBuf {
    let exe_name = if cfg!(windows) { format!("{name}.exe") } else { name.to_string() };
    if let Some(dir) = app.state::<FfmpegDir>().0.lock().unwrap().as_ref() {
        let candidate = dir.join(&exe_name);
        if candidate.exists() {
            return candidate;
        }
    }
    if let Ok(dir) = app.path().resource_dir() {
        let candidate = dir.join("binaries").join(&exe_name);
        if candidate.exists() {
            return candidate;
        }
    }
    PathBuf::from(exe_name)
}

/// Ruta de ffmpeg (la misma que usa el render), para otros módulos.
pub fn ffmpeg_path(app: &AppHandle) -> PathBuf {
    bin(app, "ffmpeg")
}

fn command(path: PathBuf) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(path);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    cmd
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoInfo {
    width: u32,
    height: u32,
    duration: f64,
    fps: f64,
    has_audio: bool,
    codec: String,
}

fn parse_rate(s: &str) -> f64 {
    match s.split_once('/') {
        Some((n, d)) => {
            let (n, d): (f64, f64) = (n.parse().unwrap_or(0.0), d.parse().unwrap_or(1.0));
            if d == 0.0 { 0.0 } else { n / d }
        }
        None => s.parse().unwrap_or(0.0),
    }
}

#[tauri::command]
pub fn probe_video(app: AppHandle, path: String) -> Result<VideoInfo, String> {
    let out = command(bin(&app, "ffprobe"))
        .args(["-v", "error", "-print_format", "json", "-show_streams", "-show_format"])
        .arg(&path)
        .output()
        .map_err(|_| "ffprobe_missing".to_string())?;
    if !out.status.success() {
        return Err(format!("probe_failed:{}", String::from_utf8_lossy(&out.stderr).trim()));
    }
    let json: serde_json::Value =
        serde_json::from_slice(&out.stdout).map_err(|e| format!("probe_failed:{e}"))?;
    let streams = json["streams"].as_array().cloned().unwrap_or_default();
    let video = streams
        .iter()
        .find(|s| s["codec_type"] == "video")
        .ok_or("no_video_stream")?;
    let duration = json["format"]["duration"]
        .as_str()
        .and_then(|d| d.parse().ok())
        .unwrap_or(0.0);
    Ok(VideoInfo {
        width: video["width"].as_u64().unwrap_or(0) as u32,
        height: video["height"].as_u64().unwrap_or(0) as u32,
        duration,
        fps: parse_rate(video["avg_frame_rate"].as_str().unwrap_or("0/1")),
        has_audio: streams.iter().any(|s| s["codec_type"] == "audio"),
        codec: video["codec_name"].as_str().unwrap_or("").to_string(),
    })
}

/// Prueba cada encoder H.264 con un mini-encode: que esté compilado no implica que haya GPU.
#[tauri::command]
pub async fn detect_encoders(app: AppHandle) -> Vec<String> {
    let candidates = ["h264_nvenc", "h264_amf", "h264_qsv", "libx264"];
    let mut ok = Vec::new();
    for enc in candidates {
        let status = command(bin(&app, "ffmpeg"))
            .args(["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i",
                   "color=c=black:s=256x256:d=0.1", "-c:v", enc, "-f", "null", "-"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
        if matches!(status, Ok(s) if s.success()) {
            ok.push(enc.to_string());
        }
    }
    ok
}

/// Guarda un archivo temporal (máscaras / bordes PNG generados en el frontend).
#[tauri::command]
pub fn write_temp_file(name: String, bytes: Vec<u8>) -> Result<String, String> {
    let dir = std::env::temp_dir().join("kakera-clips");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let safe: String = name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' { c } else { '_' })
        .collect();
    let path = dir.join(safe);
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    progress: f64,
    speed: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Done {
    ok: bool,
    error: Option<String>,
}

/// Ejecuta ffmpeg con los argumentos construidos en el frontend y emite eventos de progreso.
#[tauri::command]
pub fn render_clip(
    app: AppHandle,
    state: State<'_, RenderState>,
    args: Vec<String>,
    duration: f64,
) -> Result<(), String> {
    let mut guard = state.0.lock().unwrap();
    if guard.is_some() {
        return Err("render_busy".into());
    }
    let mut child = command(bin(&app, "ffmpeg"))
        .args(["-hide_banner", "-y", "-nostats", "-progress", "pipe:1"])
        .args(&args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| "ffmpeg_missing".to_string())?;

    let stdout = child.stdout.take().unwrap();
    let mut stderr = child.stderr.take().unwrap();
    *guard = Some(child);
    drop(guard);

    // stderr en su propio hilo para que no se llene el buffer y bloquee ffmpeg.
    let err_handle = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = stderr.read_to_string(&mut s);
        s
    });

    std::thread::spawn(move || {
        let mut speed = String::new();
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Some(v) = line.strip_prefix("speed=") {
                speed = v.trim().to_string();
            } else if let Some(v) = line.strip_prefix("out_time_us=") {
                if let Ok(us) = v.trim().parse::<f64>() {
                    let p = if duration > 0.0 { (us / 1e6 / duration).clamp(0.0, 1.0) } else { 0.0 };
                    let _ = app.emit("render-progress", Progress { progress: p, speed: speed.clone() });
                }
            }
        }
        let stderr_text = err_handle.join().unwrap_or_default();
        let state = app.state::<RenderState>();
        let child = state.0.lock().unwrap().take();
        let ok = child
            .map(|mut c| c.wait().map(|s| s.success()).unwrap_or(false))
            .unwrap_or(false);
        let error = (!ok).then(|| {
            let tail: Vec<&str> = stderr_text.lines().rev().take(12).collect();
            tail.into_iter().rev().collect::<Vec<_>>().join("\n")
        });
        let _ = app.emit("render-done", Done { ok, error });
    });
    Ok(())
}

#[tauri::command]
pub fn cancel_render(state: State<'_, RenderState>) {
    if let Some(child) = state.0.lock().unwrap().as_mut() {
        let _ = child.kill();
    }
}

#[tauri::command]
pub fn set_ffmpeg_dir(state: State<'_, FfmpegDir>, dir: Option<String>) {
    *state.0.lock().unwrap() = dir.filter(|d| !d.trim().is_empty()).map(PathBuf::from);
}

/// Devuelve la primera línea de `ffmpeg -version` para el botón "Probar" de Configuración.
#[tauri::command]
pub fn ffmpeg_version(app: AppHandle) -> Result<String, String> {
    let out = command(bin(&app, "ffmpeg"))
        .arg("-version")
        .output()
        .map_err(|_| "ffmpeg_missing".to_string())?;
    let text = String::from_utf8_lossy(&out.stdout);
    Ok(text.lines().next().unwrap_or("").to_string())
}

/// Devuelve `path` o, si ya existe en disco o está en `reserved` (otros trabajos de la cola),
/// la primera variante libre: `nombre-2.mp4`, `nombre-3.mp4`...
#[tauri::command]
pub fn unique_path(path: String, reserved: Vec<String>) -> String {
    let taken = |p: &std::path::Path| p.exists() || reserved.iter().any(|r| r.eq_ignore_ascii_case(&p.to_string_lossy()));
    let original = std::path::PathBuf::from(&path);
    if !taken(&original) {
        return path;
    }
    let stem = original.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    let ext = original.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    let dir = original.parent().map(|d| d.to_path_buf()).unwrap_or_default();
    (2..10_000)
        .map(|i| dir.join(format!("{stem}-{i}{ext}")))
        .find(|p| !taken(p))
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or(path)
}

/// Copia ligera (540p, H.264, keyframe por segundo) para previsualizar videos que el
/// reproductor no abre (MKV, HEVC...). Se reutiliza si ya existe. La exportación usa el original.
#[tauri::command]
pub async fn make_proxy(app: AppHandle, path: String, duration: f64) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        use std::hash::{Hash, Hasher};
        let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
        let mut h = std::collections::hash_map::DefaultHasher::new();
        path.hash(&mut h);
        meta.len().hash(&mut h);
        meta.modified().ok().hash(&mut h);
        let dir = std::env::temp_dir().join("kakera-clips");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let out = dir.join(format!("proxy-{:016x}.mp4", h.finish()));
        if out.exists() {
            return Ok(out.to_string_lossy().to_string());
        }
        let tmp = out.with_extension("part.mp4");
        let mut child = command(bin(&app, "ffmpeg"))
            .args(["-hide_banner", "-y", "-nostats", "-progress", "pipe:1", "-i", &path,
                   "-map", "0:v:0", "-map", "0:a:0?", "-vf", "scale=-2:540",
                   "-c:v", "libx264", "-preset", "ultrafast", "-crf", "26", "-g", "30", "-pix_fmt", "yuv420p",
                   "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"])
            .arg(&tmp)
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| "ffmpeg_missing".to_string())?;
        let stdout = child.stdout.take().unwrap();
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Some(v) = line.strip_prefix("out_time_us=") {
                if let Ok(us) = v.trim().parse::<f64>() {
                    let p = if duration > 0.0 { (us / 1e6 / duration).clamp(0.0, 1.0) } else { 0.0 };
                    let _ = app.emit("proxy-progress", p);
                }
            }
        }
        if !child.wait().map(|s| s.success()).unwrap_or(false) {
            let _ = std::fs::remove_file(&tmp);
            return Err("proxy_failed".into());
        }
        std::fs::rename(&tmp, &out).map_err(|e| e.to_string())?;
        Ok(out.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Un fotograma del video como PNG (960 px de ancho), para analizarlo en el frontend
/// (detección de cámara). Funciona con cualquier formato que FFmpeg lea.
#[tauri::command]
pub async fn grab_frame(app: AppHandle, path: String, time: f64, width: Option<u32>) -> Result<tauri::ipc::Response, String> {
    // Ancho del fotograma (sin agrandar nunca el original); más ancho = caras pequeñas detectables
    let w = width.unwrap_or(960).clamp(320, 3840);
    tauri::async_runtime::spawn_blocking(move || {
        let out = command(bin(&app, "ffmpeg"))
            .args(["-hide_banner", "-loglevel", "error", "-ss", &format!("{:.3}", time.max(0.0)), "-i", &path,
                   "-frames:v", "1", "-vf", &format!("scale='min({w},iw)':-2"), "-f", "image2pipe", "-vcodec", "png", "-"])
            .output()
            .map_err(|_| "ffmpeg_missing".to_string())?;
        if !out.status.success() || out.stdout.is_empty() {
            return Err("frame_failed".into());
        }
        Ok(tauri::ipc::Response::new(out.stdout))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Volumen del audio de todo el video, en dB, cada `step` segundos (para detectar momentos destacados).
/// Decodifica solo el audio, mono a 8 kHz, y calcula el RMS de cada ventana sin guardar el audio.
#[tauri::command]
pub async fn analyze_loudness(app: AppHandle, path: String, step: f64, duration: f64) -> Result<Vec<f32>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        const RATE: f64 = 8000.0;
        let win = ((step.clamp(0.1, 5.0)) * RATE).round() as usize;
        let mut child = command(bin(&app, "ffmpeg"))
            .args(["-hide_banner", "-loglevel", "error", "-i", &path, "-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| "ffmpeg_missing".to_string())?;
        let mut out = child.stdout.take().unwrap();
        let mut meter = LevelMeter::new(win);
        let mut buf = vec![0u8; 1 << 16];
        let mut last_emit = 0usize;
        loop {
            let n = out.read(&mut buf).map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            meter.push_bytes(&buf[..n]);
            if duration > 0.0 && meter.levels.len() - last_emit > 200 {
                last_emit = meter.levels.len();
                let _ = app.emit("loudness-progress", (meter.levels.len() as f64 * step / duration).min(1.0));
            }
        }
        let levels = meter.levels;
        let _ = child.wait();
        if levels.is_empty() {
            return Err("no_audio".into());
        }
        Ok(levels)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Calcula el volumen (dB) por ventanas a partir de audio PCM s16le que llega por bloques
/// (una muestra puede quedar partida entre dos bloques).
pub struct LevelMeter {
    win: usize,
    sum: f64,
    count: usize,
    carry: Option<u8>,
    pub levels: Vec<f32>,
}

impl LevelMeter {
    pub fn new(win: usize) -> Self {
        Self { win: win.max(1), sum: 0.0, count: 0, carry: None, levels: Vec::new() }
    }

    fn push_sample(&mut self, s: i16) {
        let v = s as f64;
        self.sum += v * v;
        self.count += 1;
        if self.count == self.win {
            let rms = (self.sum / self.count as f64).sqrt() / 32768.0;
            self.levels.push((20.0 * rms.max(1e-5).log10()) as f32);
            self.sum = 0.0;
            self.count = 0;
        }
    }

    pub fn push_bytes(&mut self, bytes: &[u8]) {
        let mut i = 0;
        if let Some(lo) = self.carry.take() {
            if let Some(&hi) = bytes.first() {
                self.push_sample(i16::from_le_bytes([lo, hi]));
                i = 1;
            } else {
                self.carry = Some(lo);
                return;
            }
        }
        while i + 1 < bytes.len() {
            self.push_sample(i16::from_le_bytes([bytes[i], bytes[i + 1]]));
            i += 2;
        }
        if i < bytes.len() {
            self.carry = Some(bytes[i]);
        }
    }
}

#[cfg(test)]
mod loudness_tests {
    use super::LevelMeter;

    fn pcm(samples: &[i16]) -> Vec<u8> {
        samples.iter().flat_map(|s| s.to_le_bytes()).collect()
    }

    #[test]
    fn silencio_y_volumen_maximo() {
        let mut m = LevelMeter::new(4);
        m.push_bytes(&pcm(&[0, 0, 0, 0, 32767, -32767, 32767, -32767]));
        assert_eq!(m.levels.len(), 2);
        assert!(m.levels[0] <= -99.0); // silencio digital → suelo de -100 dB
        assert!(m.levels[1] > -0.1); // onda cuadrada a tope ≈ 0 dB
    }

    #[test]
    fn bloques_partidos_dan_el_mismo_resultado() {
        let samples: Vec<i16> = (0..1000).map(|i| ((i * 37) % 2000 - 1000) as i16).collect();
        let bytes = pcm(&samples);
        let mut whole = LevelMeter::new(100);
        whole.push_bytes(&bytes);
        // Mismo audio en bloques de tamaño impar (muestras partidas entre bloques)
        let mut split = LevelMeter::new(100);
        for chunk in bytes.chunks(7) {
            split.push_bytes(chunk);
        }
        assert_eq!(whole.levels, split.levels);
        assert_eq!(whole.levels.len(), 10);
    }
}
