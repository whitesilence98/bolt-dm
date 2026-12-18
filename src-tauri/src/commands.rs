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
    let category = if filename.is_empty() {
        String::new()
    } else {
        crate::engine::category::classify_filename(&filename)
            .0
            .to_string()
    };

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
        status: DownloadStatus::Queued,
        error: None,
        segments: Vec::new(),
        headers: req.headers.unwrap_or_default(),
        created_at: Utc::now().to_rfc3339(),
        category,
        custom_save_dir,
        use_ytdlp: false,
        quality: None,
    };

    {
        let mut tasks = manager.tasks.lock().await;
        tasks.insert(0, task.clone());
    }
    manager.persist().await;

    spawn_download(app, manager.inner().clone(), task.id.clone());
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
