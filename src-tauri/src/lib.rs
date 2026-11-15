mod assets;
mod ffmpeg;
mod settings;
mod whisper;

use std::sync::Mutex;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(ffmpeg::RenderState(Mutex::new(None)))
        .manage(ffmpeg::FfmpegDir(Mutex::new(None)))
        .manage(whisper::Downloads::default())
        .invoke_handler(tauri::generate_handler![
            ffmpeg::probe_video,
            ffmpeg::detect_encoders,
            ffmpeg::write_temp_file,
            ffmpeg::render_clip,
            ffmpeg::cancel_render,
            ffmpeg::set_ffmpeg_dir,
            ffmpeg::ffmpeg_version,
            ffmpeg::unique_path,
            ffmpeg::make_proxy,
            ffmpeg::grab_frame,
            ffmpeg::analyze_loudness,
            settings::load_settings,
            settings::save_settings,
            settings::load_memory,
            settings::save_memory,
            settings::load_templates,
            settings::save_templates,
            assets::save_asset,
            assets::read_asset,
            assets::delete_asset,
            assets::read_user_file,
            assets::read_text_file,
            assets::write_text_file,
            assets::path_exists,
            settings::load_autosave,
            settings::save_autosave,
            settings::clear_autosave,
            whisper::whisper_status,
            whisper::whisper_download,
            whisper::whisper_cancel_download,
            whisper::whisper_delete,
            whisper::transcribe,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
