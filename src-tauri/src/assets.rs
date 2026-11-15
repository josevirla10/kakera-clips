//! Imágenes del usuario (logos, marcas de agua) en `%APPDATA%/com.kakera.clips/assets/`
//! y lectura/escritura de archivos elegidos en diálogos (importar/exportar `.kclip`).

use tauri::ipc::Response;
use tauri::{AppHandle, Manager};

fn assets_dir(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?.join("assets");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Solo nombres generados por la app (hash + .png): evita salir de la carpeta.
fn valid_name(name: &str) -> Result<(), String> {
    let ok = name.len() <= 80
        && name.ends_with(".png")
        && name.trim_end_matches(".png").chars().all(|c| c.is_ascii_hexdigit());
    if ok { Ok(()) } else { Err("invalid_asset".into()) }
}

const MAX_ASSET: usize = 8 * 1024 * 1024;

#[tauri::command]
pub fn save_asset(app: AppHandle, name: String, bytes: Vec<u8>) -> Result<(), String> {
    valid_name(&name)?;
    if bytes.len() > MAX_ASSET {
        return Err("asset_too_big".into());
    }
    let path = assets_dir(&app)?.join(&name);
    if !path.exists() {
        std::fs::write(path, bytes).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Devuelve los bytes crudos (ArrayBuffer en JS, sin pasar por JSON).
#[tauri::command]
pub fn read_asset(app: AppHandle, name: String) -> Result<Response, String> {
    valid_name(&name)?;
    let bytes = std::fs::read(assets_dir(&app)?.join(&name)).map_err(|_| "asset_missing".to_string())?;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub fn delete_asset(app: AppHandle, name: String) -> Result<(), String> {
    valid_name(&name)?;
    let _ = std::fs::remove_file(assets_dir(&app)?.join(&name));
    Ok(())
}

/// Bytes de un archivo elegido por el usuario (imagen a importar).
#[tauri::command]
pub fn read_user_file(path: String) -> Result<Response, String> {
    let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    if meta.len() > 64 * 1024 * 1024 {
        return Err("file_too_big".into());
    }
    Ok(Response::new(std::fs::read(&path).map_err(|e| e.to_string())?))
}

#[tauri::command]
pub fn read_text_file(path: String) -> Result<String, String> {
    let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    if meta.len() > 64 * 1024 * 1024 {
        return Err("file_too_big".into());
    }
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_text_file(path: String, contents: String) -> Result<(), String> {
    std::fs::write(&path, contents).map_err(|e| e.to_string())
}

/// ¿Existe el archivo? (p. ej. el video de un proyecto que pudo moverse de carpeta).
#[tauri::command]
pub fn path_exists(path: String) -> bool {
    std::path::Path::new(&path).is_file()
}
