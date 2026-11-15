//! Subtítulos automáticos con whisper.cpp (local, sin internet tras la descarga).
//!
//! - Motor y modelos se descargan bajo demanda a `%APPDATA%/com.kakera.clips/whisper/`.
//! - Las URLs están fijas aquí (repositorios oficiales): la interfaz solo elige por id.
//! - `transcribe` extrae el audio del tramo con FFmpeg y devuelve palabras con tiempos.

use serde::Serialize;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

const RELEASE: &str = "https://github.com/ggml-org/whisper.cpp/releases/download/b5454";
const MODELS: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main";

fn engine_url(id: &str) -> Option<String> {
    match id {
        "cpu" => Some(format!("{RELEASE}/whisper-bin-x64.zip")),
        "cuda" => Some(format!("{RELEASE}/whisper-bin-win-cuda-11.8.0-x64.zip")),
        _ => None,
    }
}

fn model_file(id: &str) -> Option<&'static str> {
    match id {
        "base" => Some("ggml-base-q5_1.bin"),
        "small" => Some("ggml-small-q5_1.bin"),
        "medium" => Some("ggml-medium-q5_0.bin"),
        _ => None,
    }
}

fn root(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?.join("whisper");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn engine_dir(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    Ok(root(app)?.join(format!("engine-{id}")))
}

fn model_path(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    let file = model_file(id).ok_or("unknown_model")?;
    Ok(root(app)?.join("models").join(file))
}

fn cli(app: &AppHandle, engine: &str) -> Result<PathBuf, String> {
    Ok(engine_dir(app, engine)?.join("whisper-cli.exe"))
}

fn command(path: impl AsRef<std::ffi::OsStr>) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(path);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    cmd
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WhisperStatus {
    engines: Vec<String>,
    models: Vec<String>,
}

#[tauri::command]
pub fn whisper_status(app: AppHandle) -> Result<WhisperStatus, String> {
    let engines = ["cpu", "cuda"].iter().filter(|e| cli(&app, e).map(|p| p.exists()).unwrap_or(false)).map(|s| s.to_string()).collect();
    let models = ["base", "small", "medium"].iter().filter(|m| model_path(&app, m).map(|p| p.exists()).unwrap_or(false)).map(|s| s.to_string()).collect();
    Ok(WhisperStatus { engines, models })
}

/// Descargas en curso, para poder cancelarlas.
#[derive(Default)]
pub struct Downloads(pub std::sync::Mutex<std::collections::HashMap<String, Arc<AtomicBool>>>);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadProgress {
    id: String,
    received: u64,
    total: u64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadDone {
    id: String,
    ok: bool,
    error: Option<String>,
}

fn download_to(url: &str, dest: &PathBuf, id: &str, app: &AppHandle, cancel: &AtomicBool) -> Result<(), String> {
    let resp = ureq::get(url).set("User-Agent", "kakera-clips").call().map_err(|e| format!("download_failed:{e}"))?;
    let total: u64 = resp.header("Content-Length").and_then(|v| v.parse().ok()).unwrap_or(0);
    let tmp = dest.with_extension("part");
    let mut file = std::fs::File::create(&tmp).map_err(|e| e.to_string())?;
    let mut reader = resp.into_reader();
    let mut buf = vec![0u8; 1 << 16];
    let (mut received, mut last_emit) = (0u64, 0u64);
    loop {
        if cancel.load(Ordering::Relaxed) {
            drop(file);
            let _ = std::fs::remove_file(&tmp);
            return Err("cancelled".into());
        }
        let n = reader.read(&mut buf).map_err(|e| format!("download_failed:{e}"))?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        received += n as u64;
        if received - last_emit > 512 * 1024 || received == total {
            last_emit = received;
            let _ = app.emit("whisper-download", DownloadProgress { id: id.into(), received, total });
        }
    }
    drop(file);
    if total > 0 && received != total {
        let _ = std::fs::remove_file(&tmp);
        return Err("download_failed:incomplete".into());
    }
    std::fs::rename(&tmp, dest).map_err(|e| e.to_string())
}

/// Extrae del zip solo whisper-cli.exe y las DLL (aplana la carpeta Release/).
fn install_engine(zip: &PathBuf, dir: &PathBuf) -> Result<(), String> {
    let work = dir.with_extension("extract");
    let _ = std::fs::remove_dir_all(&work);
    std::fs::create_dir_all(&work).map_err(|e| e.to_string())?;
    let status = command("tar").arg("-xf").arg(zip).arg("-C").arg(&work).status().map_err(|e| e.to_string())?;
    if !status.success() {
        return Err("extract_failed".into());
    }
    let _ = std::fs::remove_dir_all(dir);
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let mut stack = vec![work.clone()];
    while let Some(d) = stack.pop() {
        for entry in std::fs::read_dir(&d).map_err(|e| e.to_string())?.flatten() {
            let p = entry.path();
            if p.is_dir() {
                stack.push(p);
                continue;
            }
            let name = p.file_name().unwrap().to_string_lossy().to_lowercase();
            if name == "whisper-cli.exe" || name.ends_with(".dll") {
                std::fs::copy(&p, dir.join(p.file_name().unwrap())).map_err(|e| e.to_string())?;
            }
        }
    }
    let _ = std::fs::remove_dir_all(&work);
    if !dir.join("whisper-cli.exe").exists() {
        return Err("extract_failed".into());
    }
    Ok(())
}

/// Descarga el motor ("engine:cpu" / "engine:cuda") o un modelo ("model:small") en segundo plano.
#[tauri::command]
pub fn whisper_download(app: AppHandle, state: State<'_, Downloads>, id: String) -> Result<(), String> {
    let (kind, which) = id.split_once(':').ok_or("unknown_item")?;
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut map = state.0.lock().unwrap();
        if map.contains_key(&id) {
            return Err("already_downloading".into());
        }
        map.insert(id.clone(), cancel.clone());
    }
    let (kind, which) = (kind.to_string(), which.to_string());
    std::thread::spawn(move || {
        let result = (|| -> Result<(), String> {
            match kind.as_str() {
                "engine" => {
                    let url = engine_url(&which).ok_or("unknown_item")?;
                    let dir = engine_dir(&app, &which)?;
                    let zip = root(&app)?.join(format!("engine-{which}.zip"));
                    download_to(&url, &zip, &id, &app, &cancel)?;
                    let r = install_engine(&zip, &dir);
                    let _ = std::fs::remove_file(&zip);
                    r
                }
                "model" => {
                    let file = model_file(&which).ok_or("unknown_item")?;
                    let dest = model_path(&app, &which)?;
                    std::fs::create_dir_all(dest.parent().unwrap()).map_err(|e| e.to_string())?;
                    download_to(&format!("{MODELS}/{file}"), &dest, &id, &app, &cancel)
                }
                _ => Err("unknown_item".into()),
            }
        })();
        app.state::<Downloads>().0.lock().unwrap().remove(&id);
        let _ = app.emit("whisper-download-done", DownloadDone { id, ok: result.is_ok(), error: result.err() });
    });
    Ok(())
}

#[tauri::command]
pub fn whisper_cancel_download(state: State<'_, Downloads>, id: String) {
    if let Some(flag) = state.0.lock().unwrap().get(&id) {
        flag.store(true, Ordering::Relaxed);
    }
}

#[tauri::command]
pub fn whisper_delete(app: AppHandle, id: String) -> Result<(), String> {
    let (kind, which) = id.split_once(':').ok_or("unknown_item")?;
    match kind {
        "engine" => {
            engine_url(which).ok_or("unknown_item")?;
            let _ = std::fs::remove_dir_all(engine_dir(&app, which)?);
        }
        "model" => {
            let _ = std::fs::remove_file(model_path(&app, which)?);
        }
        _ => return Err("unknown_item".into()),
    }
    Ok(())
}

#[derive(Serialize, Debug)]
pub struct Word {
    text: String,
    start: f64,
    end: f64,
}

#[derive(Serialize, Debug)]
pub struct Transcript {
    language: String,
    words: Vec<Word>,
}

/// Transcribe el tramo [start, end] del video. Tiempos devueltos relativos al inicio del tramo.
#[tauri::command]
pub async fn transcribe(app: AppHandle, input: String, start: f64, end: f64, engine: String, model: String, language: String) -> Result<Transcript, String> {
    tauri::async_runtime::spawn_blocking(move || transcribe_blocking(&app, &input, start, end, &engine, &model, &language))
        .await
        .map_err(|e| e.to_string())?
}

fn transcribe_blocking(app: &AppHandle, input: &str, start: f64, end: f64, engine: &str, model: &str, language: &str) -> Result<Transcript, String> {
    let cli = cli(app, engine)?;
    if !cli.exists() {
        return Err("whisper_missing".into());
    }
    let model = model_path(app, model)?;
    if !model.exists() {
        return Err("model_missing".into());
    }
    let lang = if ["auto", "es", "en", "pt", "fr", "it", "de"].contains(&language) { language } else { "auto" };
    let work = std::env::temp_dir().join("kakera-clips").join(format!("tr-{}", std::process::id()));
    std::fs::create_dir_all(&work).map_err(|e| e.to_string())?;
    let wav = work.join("audio.wav");
    let out = work.join("out");

    // 1) Audio del tramo: 16 kHz mono (lo que espera Whisper)
    let status = command(crate::ffmpeg::ffmpeg_path(app))
        .args(["-hide_banner", "-loglevel", "error", "-y", "-ss", &format!("{start:.3}"), "-t", &format!("{:.3}", (end - start).max(0.1)), "-i", input, "-vn", "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le"])
        .arg(&wav)
        .status()
        .map_err(|_| "ffmpeg_missing".to_string())?;
    if !status.success() {
        return Err("no_audio".into());
    }

    // 2) Whisper con una "línea" por palabra (-ml 1 -sow) y salida JSON
    let threads = std::thread::available_parallelism().map(|n| n.get().min(8)).unwrap_or(4).to_string();
    let mut child = command(&cli)
        .args(["-m"]).arg(&model)
        .args(["-f"]).arg(&wav)
        .args(["-l", lang, "-ml", "1", "-sow", "-oj", "-np", "-pp", "-t", &threads, "-of"]).arg(&out)
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| "whisper_missing".to_string())?;
    let stderr = child.stderr.take().unwrap();
    let mut tail: Vec<String> = Vec::new();
    for line in BufReader::new(stderr).lines().map_while(Result::ok) {
        if let Some(p) = line.split("progress =").nth(1) {
            if let Ok(pct) = p.trim().trim_end_matches('%').trim().parse::<f64>() {
                let _ = app.emit("transcribe-progress", pct / 100.0);
            }
        }
        tail.push(line);
        if tail.len() > 8 {
            tail.remove(0);
        }
    }
    let ok = child.wait().map(|s| s.success()).unwrap_or(false);
    let json_path = out.with_extension("json");
    if !ok || !json_path.exists() {
        let _ = std::fs::remove_dir_all(&work);
        return Err(format!("transcribe_failed:{}", tail.join(" | ")));
    }
    let text = std::fs::read_to_string(&json_path).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_dir_all(&work);
    parse_transcript(&text)
}

/// Lee el JSON de whisper-cli (`-ml 1 -sow -oj`): un segmento por palabra con offsets en ms.
fn parse_transcript(text: &str) -> Result<Transcript, String> {
    let json: serde_json::Value = serde_json::from_str(text).map_err(|e| format!("transcribe_failed:{e}"))?;
    let language = json["result"]["language"].as_str().unwrap_or("").to_string();
    let words = json["transcription"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|seg| {
                    let t = seg["text"].as_str()?.trim().to_string();
                    if t.is_empty() {
                        return None;
                    }
                    let from = seg["offsets"]["from"].as_f64()? / 1000.0;
                    let to = seg["offsets"]["to"].as_f64()? / 1000.0;
                    Some(Word { text: t, start: from, end: to.max(from + 0.05) })
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(Transcript { language, words })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Extracto real de la salida de whisper-cli con la voz de prueba en español.
    const SAMPLE: &str = r#"{
      "result": { "language": "es" },
      "transcription": [
        { "offsets": { "from": 0, "to": 70 }, "text": "" },
        { "offsets": { "from": 70, "to": 360 }, "text": " ¿Qué" },
        { "offsets": { "from": 360, "to": 900 }, "text": " jugada" },
        { "offsets": { "from": 900, "to": 900 }, "text": " increíble?" }
      ]
    }"#;

    #[test]
    fn parses_words_skipping_empty_and_converting_to_seconds() {
        let t = parse_transcript(SAMPLE).unwrap();
        assert_eq!(t.language, "es");
        let texts: Vec<_> = t.words.iter().map(|w| w.text.as_str()).collect();
        assert_eq!(texts, ["¿Qué", "jugada", "increíble?"]);
        assert!((t.words[0].start - 0.07).abs() < 1e-9);
        assert!((t.words[1].end - 0.9).abs() < 1e-9);
        // Palabra con duración 0: se le da una mínima
        assert!(t.words[2].end > t.words[2].start);
    }

    #[test]
    fn rejects_invalid_json() {
        assert!(parse_transcript("no es json").unwrap_err().starts_with("transcribe_failed"));
    }

    /// Instala el motor desde un zip real (solo si se indica dónde está).
    #[test]
    fn installs_engine_from_real_zip() {
        let Ok(zip) = std::env::var("KAKERA_TEST_WHISPER_ZIP") else { return };
        let dir = std::env::temp_dir().join(format!("kakera-engine-test-{}", std::process::id()));
        install_engine(&PathBuf::from(zip), &dir).unwrap();
        assert!(dir.join("whisper-cli.exe").exists());
        assert!(dir.join("whisper.dll").exists());
        // Solo whisper-cli.exe y DLL, nada de los demás ejecutables
        let exes: Vec<_> = std::fs::read_dir(&dir).unwrap().flatten()
            .filter(|e| e.path().extension().map(|x| x == "exe").unwrap_or(false)).collect();
        assert_eq!(exes.len(), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
