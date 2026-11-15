//! Archivos JSON persistentes en `%APPDATA%/com.kakera.clips/`:
//! - `settings.json`: preferencias del usuario.
//! - `memory.json`: estado recordado (recortes por plantilla, última plantilla).
//! - `templates.json`: diseños editados de fábrica y plantillas propias.
//! - `autosave.json`: la sesión en curso (para continuar donde se dejó).

use tauri::{AppHandle, Manager};

fn path(app: &AppHandle, file: &str) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(file))
}

fn load(app: &AppHandle, file: &str) -> Option<serde_json::Value> {
    let text = std::fs::read_to_string(path(app, file).ok()?).ok()?;
    serde_json::from_str(&text).ok()
}

fn save(app: &AppHandle, file: &str, value: &serde_json::Value) -> Result<(), String> {
    let p = path(app, file)?;
    let tmp = p.with_extension("json.tmp");
    let text = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
    // Escritura atómica: si se corta a mitad no se pierde la versión anterior.
    std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &p).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn load_settings(app: AppHandle) -> Option<serde_json::Value> {
    load(&app, "settings.json")
}

#[tauri::command]
pub fn save_settings(app: AppHandle, value: serde_json::Value) -> Result<(), String> {
    save(&app, "settings.json", &value)
}

#[tauri::command]
pub fn load_memory(app: AppHandle) -> Option<serde_json::Value> {
    load(&app, "memory.json")
}

#[tauri::command]
pub fn save_memory(app: AppHandle, value: serde_json::Value) -> Result<(), String> {
    save(&app, "memory.json", &value)
}

#[tauri::command]
pub fn load_templates(app: AppHandle) -> Option<serde_json::Value> {
    load(&app, "templates.json")
}

#[tauri::command]
pub fn save_templates(app: AppHandle, value: serde_json::Value) -> Result<(), String> {
    save(&app, "templates.json", &value)
}

/// Autoguardado de la sesión actual (para "Continuar donde lo dejaste").
#[tauri::command]
pub fn load_autosave(app: AppHandle) -> Option<serde_json::Value> {
    load(&app, "autosave.json")
}

#[tauri::command]
pub fn save_autosave(app: AppHandle, value: serde_json::Value) -> Result<(), String> {
    save(&app, "autosave.json", &value)
}

#[tauri::command]
pub fn clear_autosave(app: AppHandle) {
    if let Ok(p) = path(&app, "autosave.json") {
        let _ = std::fs::remove_file(p);
    }
}
