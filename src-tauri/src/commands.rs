use crate::engine::downloader::{part_file_for, spawn_download};
use crate::engine::probe::sanitize_filename;
use crate::engine::DownloadManager;
use crate::models::{AddDownloadRequest, AppSettings, DownloadStatus, DownloadTask, ProgressPayload};
use crate::storage;
use chrono::Utc;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_autostart::ManagerExt;
use uuid::Uuid;

#[tauri::command]
pub async fn list_downloads(manager: State<'_, Arc<DownloadManager>>) -> Result<Vec<DownloadTask>, String> {
    let tasks = manager.tasks.lock().await;
    Ok(tasks.clone())
}

#[tauri::command]
pub async fn add_download(
    app: AppHandle,
    manager: State<'_, Arc<DownloadManager>>,
    req: AddDownloadRequest,
) -> Result<DownloadTask, String> {
    let url = req.url.trim().to_string();
    if url.is_empty() {
        return Err("URL cannot be empty".to_string());
    }

    let settings = manager.settings.lock().await.clone();
    let custom_dir = req.save_dir.filter(|s| !s.trim().is_empty());
    let custom_save_dir = custom_dir
        .as_deref()
        .map(|d| !d.eq_ignore_ascii_case(settings.default_save_dir.trim()))
        .unwrap_or(false);
    let save_dir = custom_dir.unwrap_or(settings.default_save_dir);
    let connections = req
        .connections
        .unwrap_or(settings.default_connections)
        .clamp(1, 32);
    let filename = req
        .filename
        .map(|f| sanitize_filename(&f))
        .unwrap_or_default();
    let category = req
        .category
        .filter(|c| !c.trim().is_empty())
        .unwrap_or_else(|| {
            if filename.is_empty() {
                String::new()
            } else {
                crate::engine::category::classify_filename(&filename)
                    .0
                    .to_string()
            }
        });
    let start_mode = req.start_mode.unwrap_or_else(|| "now".to_string());
    let engine = req.engine.unwrap_or_else(|| "auto".to_string());
    let use_ytdlp = req.use_ytdlp.unwrap_or(engine == "ytdlp");

    let task = DownloadTask {
        id: Uuid::new_v4().to_string(),
        url,
        filename,
        save_dir,
        total_size: None,
        downloaded: 0,
        speed_bps: 0,
        connections,
        supports_range: false,
        status: if start_mode == "now" {
            DownloadStatus::Queued
        } else {
            DownloadStatus::Paused
        },
        error: None,
        segments: Vec::new(),
        headers: req.headers.unwrap_or_default(),
        created_at: Utc::now().to_rfc3339(),
        category,
        custom_save_dir,
        use_ytdlp,
        quality: req.quality,
        engine,
        duplicate_rule: req.duplicate_rule.unwrap_or_else(|| "rename".to_string()),
        start_mode: start_mode.clone(),
        schedule_time: req.schedule_time,
        container: req.container,
        clip_start: req.clip_start,
        clip_end: req.clip_end,
        embed_subtitles: req.embed_subtitles.unwrap_or(false),
        strip_ts_headers: req.strip_ts_headers.unwrap_or(false),
        speed_cap_kbps: req.speed_cap_kbps.unwrap_or(0),
    };

    {
        let mut tasks = manager.tasks.lock().await;
        tasks.insert(0, task.clone());
    }
    manager.persist().await;

    if start_mode == "now" {
        spawn_download(app, manager.inner().clone(), task.id.clone());
    }
    Ok(task)
}

#[tauri::command]
pub async fn pause_download(
    app: AppHandle,
    manager: State<'_, Arc<DownloadManager>>,
    id: String,
) -> Result<(), String> {
    if let Some(tok) = manager.tokens.lock().await.get(&id) {
        tok.cancel();
    }

    {
        let mut tasks = manager.tasks.lock().await;
        if let Some(t) = tasks.iter_mut().find(|t| t.id == id) {
            t.status = DownloadStatus::Paused;
            t.speed_bps = 0;
            let _ = app.emit("download-progress", ProgressPayload { task: t.clone() });
        }
    }
    manager.persist().await;
    Ok(())
}

#[tauri::command]
pub async fn resume_download(
    app: AppHandle,
    manager: State<'_, Arc<DownloadManager>>,
    id: String,
) -> Result<(), String> {
    let exists = {
        let tasks = manager.tasks.lock().await;
        tasks.iter().any(|t| t.id == id)
    };
    if !exists {
        return Err("Task not found".to_string());
    }

    spawn_download(app, manager.inner().clone(), id);
    Ok(())
}

#[tauri::command]
pub async fn cancel_download(
    app: AppHandle,
    manager: State<'_, Arc<DownloadManager>>,
    id: String,
) -> Result<(), String> {
    if let Some(tok) = manager.tokens.lock().await.get(&id) {
        tok.cancel();
    }

    let part_path = {
        let mut tasks = manager.tasks.lock().await;
        if let Some(t) = tasks.iter_mut().find(|t| t.id == id) {
            t.status = DownloadStatus::Cancelled;
            t.speed_bps = 0;
            let _ = app.emit("download-progress", ProgressPayload { task: t.clone() });
            Some(part_file_for(&t.save_dir, &t.filename))
        } else {
            None
        }
    };

    if let Some(path) = part_path {
        let _ = tokio::fs::remove_file(path).await;
    }

    manager.persist().await;
    Ok(())
}

#[tauri::command]
pub async fn remove_download(
    manager: State<'_, Arc<DownloadManager>>,
    id: String,
) -> Result<(), String> {
    if let Some(tok) = manager.tokens.lock().await.get(&id) {
        tok.cancel();
    }

    let part_path = {
        let mut tasks = manager.tasks.lock().await;
        let path = tasks
            .iter()
            .find(|t| t.id == id)
            .map(|t| part_file_for(&t.save_dir, &t.filename));
        tasks.retain(|t| t.id != id);
        path
    };

    if let Some(path) = part_path {
        let _ = tokio::fs::remove_file(path).await;
    }

    manager.persist().await;
    Ok(())
}

#[tauri::command]
pub async fn pause_all_downloads(
    app: AppHandle,
    manager: State<'_, Arc<DownloadManager>>,
) -> Result<(), String> {
    pause_all_internal(&app, manager.inner()).await;
    Ok(())
}

pub async fn pause_all_internal(app: &AppHandle, manager: &Arc<DownloadManager>) {
    {
        let tokens = manager.tokens.lock().await;
        for tok in tokens.values() {
            tok.cancel();
        }
    }
    {
        let mut tasks = manager.tasks.lock().await;
        for t in tasks.iter_mut() {
            if matches!(
                t.status,
                DownloadStatus::Queued | DownloadStatus::Probing | DownloadStatus::Downloading
            ) {
                t.status = DownloadStatus::Paused;
                t.speed_bps = 0;
                let _ = app.emit("download-progress", ProgressPayload { task: t.clone() });
            }
        }
    }
    manager.persist().await;
}

#[tauri::command]
pub async fn get_settings(manager: State<'_, Arc<DownloadManager>>) -> Result<AppSettings, String> {
    Ok(manager.settings.lock().await.clone())
}

#[tauri::command]
pub async fn update_settings(
    app: AppHandle,
    manager: State<'_, Arc<DownloadManager>>,
    mut settings: AppSettings,
) -> Result<AppSettings, String> {
    settings.default_connections = settings.default_connections.clamp(1, 32);
    settings.max_concurrent_downloads = settings.max_concurrent_downloads.clamp(1, 10);

    // Sync Windows autostart registry entry
    let autolaunch = app.autolaunch();
    if settings.launch_on_startup {
        let _ = autolaunch.enable();
    } else {
        let _ = autolaunch.disable();
    }

    let mut current = manager.settings.lock().await;
    *current = settings.clone();
    storage::save_settings(&current);
    if settings.auto_categorize {
        crate::engine::category::ensure_category_tree(&settings.default_save_dir);
    }
    Ok(settings)
}

#[tauri::command]
pub async fn reset_settings(
    app: AppHandle,
    manager: State<'_, Arc<DownloadManager>>,
) -> Result<AppSettings, String> {
    update_settings(app, manager, AppSettings::default()).await
}

#[tauri::command]
pub async fn execute_post_action(action: String) -> Result<(), String> {
    use std::process::Command;
    match action.as_str() {
        "shutdown" => {
            Command::new("shutdown")
                .args(["/s", "/t", "0"])
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        "sleep" => {
            Command::new("rundll32.exe")
                .args(["powrprof.dll,SetSuspendState", "0,1,0"])
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        _ => {}
    }
    Ok(())
}

#[tauri::command]
pub async fn sync_toast_window(
    app: AppHandle,
    visible: bool,
    height: f64,
) -> Result<(), String> {
    use tauri::Manager;
    let Some(win) = app.get_webview_window("toast-overlay") else {
        return Ok(());
    };

    if !visible || height <= 0.0 {
        let _ = win.hide();
        return Ok(());
    }

    let width_logical = 396.0_f64;
    if let Ok(Some(monitor)) = win.primary_monitor() {
        let scale = monitor.scale_factor();
        let wa = monitor.work_area();
        let margin_px = (16.0 * scale).round() as i32;
        let max_h_logical = ((wa.size.height as f64) / scale - 32.0).max(120.0);
        let clamped_h = height.clamp(60.0, max_h_logical);
        let width_px = (width_logical * scale).round() as i32;
        let height_px = (clamped_h * scale).round() as i32;
        let x = wa.position.x + (wa.size.width as i32) - width_px - margin_px;
        let y = wa.position.y + (wa.size.height as i32) - height_px - margin_px;
        let _ = win.set_size(tauri::LogicalSize::new(width_logical, clamped_h));
        let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
    } else {
        let _ = win.set_size(tauri::LogicalSize::new(width_logical, height.clamp(60.0, 600.0)));
    }

    let _ = win.show();
    Ok(())
}

#[tauri::command]
pub async fn focus_main_window(app: AppHandle) -> Result<(), String> {
    use tauri::Manager;
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
    Ok(())
}

#[tauri::command]
pub async fn hide_main_window(app: AppHandle) -> Result<(), String> {
    use tauri::Manager;
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
    Ok(())
}

#[tauri::command]
pub async fn quit_app(app: AppHandle) -> Result<(), String> {
    use tauri::Manager;
    if let Some(overlay) = app.get_webview_window("toast-overlay") {
        let _ = overlay.close();
    }
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub async fn open_extension_folder(app: AppHandle) -> Result<(), String> {
    use tauri::Manager;
    use tauri_plugin_opener::OpenerExt;

    // Packaged builds: bundled as a resource (see tauri.conf.json `bundle.resources`).
    // Dev builds: resource dir isn't populated, so fall back to the repo-relative path.
    let candidate = app
        .path()
        .resource_dir()
        .ok()
        .map(|d| d.join("chrome-extension"))
        .filter(|p| p.exists())
        .unwrap_or_else(|| std::path::PathBuf::from("../chrome-extension"));

    if !candidate.exists() {
        return Err("Extension folder not found".to_string());
    }

    app.opener()
        .open_path(candidate.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_disk_space(path: String) -> Result<crate::models::DiskSpace, String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;

    // Resolve to the volume root (e.g. "C:\Users\me\Downloads" -> "C:\\")
    let root = std::path::Path::new(&path)
        .components()
        .next()
        .map(|c| format!("{}\\", c.as_os_str().to_string_lossy()))
        .unwrap_or_else(|| "C:\\".to_string());

    let wide: Vec<u16> = std::ffi::OsStr::new(&root)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    let mut free_available: u64 = 0;
    let mut total_bytes: u64 = 0;
    let mut total_free: u64 = 0;

    let ok = unsafe {
        GetDiskFreeSpaceExW(
            wide.as_ptr(),
            &mut free_available,
            &mut total_bytes,
            &mut total_free,
        )
    };

    if ok == 0 {
        return Err(format!("Failed to read disk space for {root}"));
    }

    Ok(crate::models::DiskSpace {
        total_bytes,
        free_bytes: free_available,
    })
}

#[tauri::command]
pub async fn update_download(
    app: AppHandle,
    manager: State<'_, Arc<DownloadManager>>,
    id: String,
    req: AddDownloadRequest,
) -> Result<DownloadTask, String> {
    let updated = {
        let mut tasks = manager.tasks.lock().await;
        let t = tasks
            .iter_mut()
            .find(|t| t.id == id)
            .ok_or_else(|| "Task not found".to_string())?;
        if !req.url.trim().is_empty() {
            t.url = req.url.trim().to_string();
        }
        if let Some(f) = req.filename.filter(|s| !s.trim().is_empty()) {
            t.filename = sanitize_filename(&f);
        }
        if let Some(dir) = req.save_dir.filter(|s| !s.trim().is_empty()) {
            t.save_dir = dir;
            t.custom_save_dir = true;
        }
        if let Some(c) = req.connections {
            t.connections = c.clamp(1, 32);
        }
        if let Some(h) = req.headers {
            t.headers = h;
        }
        if let Some(cat) = req.category {
            t.category = cat;
        }
        if let Some(eng) = req.engine {
            t.use_ytdlp = req.use_ytdlp.unwrap_or(eng == "ytdlp");
            t.engine = eng;
        }
        if let Some(q) = req.quality {
            t.quality = Some(q);
        }
        if let Some(rule) = req.duplicate_rule {
            t.duplicate_rule = rule;
        }
        if let Some(mode) = req.start_mode {
            t.start_mode = mode;
        }
        t.schedule_time = req.schedule_time;
        t.container = req.container;
        t.clip_start = req.clip_start;
        t.clip_end = req.clip_end;
        if let Some(v) = req.embed_subtitles {
            t.embed_subtitles = v;
        }
        if let Some(v) = req.strip_ts_headers {
            t.strip_ts_headers = v;
        }
        if let Some(cap) = req.speed_cap_kbps {
            t.speed_cap_kbps = cap;
        }
        let cloned = t.clone();
        let _ = app.emit("download-progress", ProgressPayload { task: cloned.clone() });
        cloned
    };
    manager.persist().await;
    Ok(updated)
}

#[derive(serde::Serialize)]
pub struct ProbeUrlResult {
    pub filename: String,
    pub total_size: Option<u64>,
    pub supports_range: bool,
    pub content_type: Option<String>,
}

#[tauri::command]
pub async fn probe_url_info(
    manager: State<'_, Arc<DownloadManager>>,
    url: String,
    headers: Option<std::collections::HashMap<String, String>>,
) -> Result<ProbeUrlResult, String> {
    let settings = manager.settings.lock().await.clone();
    let hdrs = headers.unwrap_or_default();
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(settings.connect_timeout_secs.max(5)))
        .build()
        .map_err(|e| e.to_string())?;
    let mut req = client.head(url.trim()).header("User-Agent", &settings.user_agent);
    for (k, v) in &hdrs {
        req = req.header(k, v);
    }
    let resp = req.send().await.map_err(|e| e.to_string())?;
    let total_size = resp
        .headers()
        .get(reqwest::header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok());
    let supports_range = resp
        .headers()
        .get(reqwest::header::ACCEPT_RANGES)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.eq_ignore_ascii_case("bytes"))
        .unwrap_or(false);
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());
    let filename = url
        .trim()
        .split('?')
        .next()
        .and_then(|p| p.rsplit('/').next())
        .filter(|s| !s.is_empty())
        .map(sanitize_filename)
        .unwrap_or_else(|| "download.bin".to_string());
    Ok(ProbeUrlResult {
        filename,
        total_size,
        supports_range,
        content_type,
    })
}

#[tauri::command]
pub async fn rename_download_file(
    app: AppHandle,
    manager: State<'_, Arc<DownloadManager>>,
    id: String,
    new_name: String,
) -> Result<DownloadTask, String> {
    let clean = sanitize_filename(new_name.trim());
    if clean.is_empty() {
        return Err("Filename cannot be empty".to_string());
    }
    let updated = {
        let mut tasks = manager.tasks.lock().await;
        let t = tasks
            .iter_mut()
            .find(|t| t.id == id)
            .ok_or_else(|| "Task not found".to_string())?;
        let old_path = std::path::Path::new(&t.save_dir).join(&t.filename);
        let new_path = std::path::Path::new(&t.save_dir).join(&clean);
        if old_path.exists() && old_path != new_path {
            std::fs::rename(&old_path, &new_path).map_err(|e| e.to_string())?;
        }
        t.filename = clean;
        let cloned = t.clone();
        let _ = app.emit("download-progress", ProgressPayload { task: cloned.clone() });
        cloned
    };
    manager.persist().await;
    Ok(updated)
}

#[tauri::command]
pub async fn move_download_file(
    app: AppHandle,
    manager: State<'_, Arc<DownloadManager>>,
    id: String,
    new_dir: String,
) -> Result<DownloadTask, String> {
    let target_dir = new_dir.trim().to_string();
    if target_dir.is_empty() {
        return Err("Destination folder cannot be empty".to_string());
    }
    let updated = {
        let mut tasks = manager.tasks.lock().await;
        let t = tasks
            .iter_mut()
            .find(|t| t.id == id)
            .ok_or_else(|| "Task not found".to_string())?;
        let old_path = std::path::Path::new(&t.save_dir).join(&t.filename);
        let new_path = std::path::Path::new(&target_dir).join(&t.filename);
        if old_path.exists() && old_path != new_path {
            std::fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;
            if std::fs::rename(&old_path, &new_path).is_err() {
                std::fs::copy(&old_path, &new_path).map_err(|e| e.to_string())?;
                let _ = std::fs::remove_file(&old_path);
            }
        }
        t.save_dir = target_dir;
        t.custom_save_dir = true;
        let cloned = t.clone();
        let _ = app.emit("download-progress", ProgressPayload { task: cloned.clone() });
        cloned
    };
    manager.persist().await;
    Ok(updated)
}

#[tauri::command]
pub async fn delete_download_with_file(
    manager: State<'_, Arc<DownloadManager>>,
    id: String,
) -> Result<(), String> {
    if let Some(tok) = manager.tokens.lock().await.remove(&id) {
        tok.cancel();
    }
    let removed = {
        let mut tasks = manager.tasks.lock().await;
        let pos = tasks.iter().position(|t| t.id == id);
        pos.map(|i| tasks.remove(i))
    };
    if let Some(task) = removed {
        let full = std::path::Path::new(&task.save_dir).join(&task.filename);
        if full.exists() {
            let _ = std::fs::remove_file(&full);
        }
        let part = part_file_for(&task.save_dir, &task.filename);
        if part.exists() {
            let _ = std::fs::remove_file(&part);
        }
    }
    manager.persist().await;
    Ok(())
}

#[tauri::command]
pub async fn verify_file_sha256(path: String) -> Result<String, String> {
    if !std::path::Path::new(&path).exists() {
        return Err("File not found on disk".to_string());
    }
    #[cfg(target_os = "windows")]
    let output = std::process::Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            &format!(
                "(Get-FileHash -Algorithm SHA256 -LiteralPath '{}').Hash",
                path.replace('\'', "''")
            ),
        ])
        .output()
        .map_err(|e| e.to_string())?;
    #[cfg(not(target_os = "windows"))]
    let output = std::process::Command::new("sha256sum")
        .arg(&path)
        .output()
        .map_err(|e| e.to_string())?;

    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    let hash = String::from_utf8_lossy(&output.stdout)
        .split_whitespace()
        .next()
        .unwrap_or("")
        .to_lowercase();
    Ok(hash)
}

#[derive(serde::Serialize)]
pub struct EngineHealthResult {
    pub ytdlp_version: Option<String>,
    pub ffmpeg_version: Option<String>,
    pub bridge_addr: String,
    pub bridge_ok: bool,
}

#[tauri::command]
pub async fn check_engine_health(
    manager: State<'_, Arc<DownloadManager>>,
) -> Result<EngineHealthResult, String> {
    let s = manager.settings.lock().await.clone();
    let ytdlp_bin = if s.ytdlp_path.trim().is_empty() {
        "yt-dlp".to_string()
    } else {
        s.ytdlp_path.clone()
    };
    let ffmpeg_bin = if s.ffmpeg_path.trim().is_empty() {
        "ffmpeg".to_string()
    } else {
        s.ffmpeg_path.clone()
    };
    let ytdlp_version = std::process::Command::new(&ytdlp_bin)
        .arg("--version")
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string());
    let ffmpeg_version = std::process::Command::new(&ffmpeg_bin)
        .arg("-version")
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| {
            String::from_utf8_lossy(&o.stdout)
                .lines()
                .next()
                .map(|l| l.trim().to_string())
        });
    let bridge_ok = tokio::net::TcpStream::connect(crate::bridge::BRIDGE_ADDR)
        .await
        .is_ok();
    Ok(EngineHealthResult {
        ytdlp_version,
        ffmpeg_version,
        bridge_addr: crate::bridge::BRIDGE_ADDR.to_string(),
        bridge_ok,
    })
}

#[tauri::command]
pub async fn update_ytdlp(manager: State<'_, Arc<DownloadManager>>) -> Result<String, String> {
    let s = manager.settings.lock().await.clone();
    let ytdlp_bin = if s.ytdlp_path.trim().is_empty() {
        "yt-dlp".to_string()
    } else {
        s.ytdlp_path.clone()
    };
    let output = std::process::Command::new(&ytdlp_bin)
        .arg("-U")
        .output()
        .map_err(|e| format!("Failed to run yt-dlp: {e}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if output.status.success() {
        Ok(if stdout.is_empty() { "yt-dlp is up to date".to_string() } else { stdout })
    } else {
        Err(if stderr.is_empty() { stdout } else { stderr })
    }
}

#[tauri::command]
pub async fn export_download_list(
    manager: State<'_, Arc<DownloadManager>>,
    path: String,
) -> Result<usize, String> {
    let tasks = manager.tasks.lock().await.clone();
    let count = tasks.len();
    let content = if path.to_lowercase().ends_with(".txt") {
        tasks
            .iter()
            .map(|t| t.url.as_str())
            .collect::<Vec<_>>()
            .join("\n")
    } else {
        serde_json::to_string_pretty(&tasks).map_err(|e| e.to_string())?
    };
    std::fs::write(&path, content).map_err(|e| e.to_string())?;
    Ok(count)
}

#[tauri::command]
pub async fn import_urls_from_file(path: String) -> Result<Vec<String>, String> {
    let content = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let urls: Vec<String> = content
        .lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty() && !l.starts_with('#') && (l.starts_with("http://") || l.starts_with("https://")))
        .map(|l| l.to_string())
        .collect();
    Ok(urls)
}

#[tauri::command]
pub async fn open_diagnostics_folder() -> Result<(), String> {
    let dir = dirs::data_local_dir()
        .or_else(dirs::config_dir)
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join("bolt-dm");
    let _ = std::fs::create_dir_all(&dir);
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
