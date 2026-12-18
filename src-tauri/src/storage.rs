use crate::models::{AppSettings, DownloadTask};
use std::fs;
use std::path::PathBuf;

pub fn app_data_dir() -> PathBuf {
    let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
    let dir = base.join("bolt-dm");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn load_tasks() -> Vec<DownloadTask> {
    let path = app_data_dir().join("tasks.json");
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save_tasks(tasks: &[DownloadTask]) {
    let path = app_data_dir().join("tasks.json");
    if let Ok(json) = serde_json::to_string_pretty(tasks) {
        let _ = fs::write(path, json);
    }
}

pub fn load_settings() -> AppSettings {
    let path = app_data_dir().join("settings.json");
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save_settings(settings: &AppSettings) {
    let path = app_data_dir().join("settings.json");
    if let Ok(json) = serde_json::to_string_pretty(settings) {
        let _ = fs::write(path, json);
    }
}
