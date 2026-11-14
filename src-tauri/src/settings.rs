//! Configuración persistente en `%APPDATA%/com.kakera.clips/settings.json`.

use tauri::{AppHandle, Manager};

fn path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("settings.json"))
}

#[tauri::command]
pub fn load_settings(app: AppHandle) -> Option<serde_json::Value> {
    let p = path(&app).ok()?;
    let text = std::fs::read_to_string(p).ok()?;
    serde_json::from_str(&text).ok()
}

#[tauri::command]
pub fn save_settings(app: AppHandle, value: serde_json::Value) -> Result<(), String> {
    let p = path(&app)?;
    let tmp = p.with_extension("json.tmp");
    let text = serde_json::to_string_pretty(&value).map_err(|e| e.to_string())?;
    // Escritura atómica: si se corta a mitad no se pierde la configuración anterior.
    std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &p).map_err(|e| e.to_string())
}
