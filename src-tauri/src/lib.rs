mod bridge;
mod commands;
mod engine;
mod models;
mod storage;

use engine::downloader::spawn_download;
use engine::DownloadManager;
use models::{CloseBehavior, DownloadStatus};
use std::sync::Arc;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let manager = Arc::new(DownloadManager::new());

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .manage(manager.clone())
        .setup(move |app| {
            // 1. Build System Tray icon & menu
            let show_i = MenuItem::with_id(app, "show", "Show Bolt DM", true, None::<&str>)?;
            let pause_i = MenuItem::with_id(app, "pause_all", "Pause All Downloads", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "Quit Bolt DM", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &pause_i, &quit_i])?;

            let mgr_menu = manager.clone();
            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Bolt DM")
                .show_menu_on_left_click(false)
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.unminimize();
                            let _ = w.set_focus();
                        }
                    }
                    "pause_all" => {
                        let handle = app.clone();
                        let mgr = mgr_menu.clone();
                        tauri::async_runtime::spawn(async move {
                            commands::pause_all_internal(&handle, &mgr).await;
                        });
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.unminimize();
                            let _ = w.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _tray = tray_builder.build(app)?;

            // 2. Startup minimized check
            let launched_minimized = std::env::args().any(|a| a == "--minimized");
            let settings_snapshot = tauri::async_runtime::block_on(async {
                manager.settings.lock().await.clone()
            });

            if launched_minimized || settings_snapshot.start_minimized {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
            }

            // 3. Auto-resume unfinished downloads if enabled
            if settings_snapshot.auto_resume_on_start {
                let handle = app.handle().clone();
                let mgr = manager.clone();
                tauri::async_runtime::spawn(async move {
                    let paused_ids: Vec<String> = {
                        let tasks = mgr.tasks.lock().await;
                        tasks
                            .iter()
                            .filter(|t| t.status == DownloadStatus::Paused)
                            .map(|t| t.id.clone())
                            .collect()
                    };
                    for id in paused_ids {
                        spawn_download(handle.clone(), mgr.clone(), id);
                    }
                });
            }

            // 4. Start local HTTP bridge for the Chrome extension (127.0.0.1:17890)
            bridge::start_bridge(app.handle().clone(), manager.clone());

            // 5. Create hidden floating desktop notification overlay window
            let _ = WebviewWindowBuilder::new(
                app,
                "toast-overlay",
                WebviewUrl::App("index.html#toast".into()),
            )
            .title("Bolt DM Notifications")
            .inner_size(396.0, 120.0)
            .decorations(false)
            .transparent(true)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .shadow(false)
            .focused(false)
            .visible(false)
            .build();

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                let mgr = window.state::<Arc<DownloadManager>>();
                let close_behavior = tauri::async_runtime::block_on(async {
                    mgr.settings.lock().await.close_behavior.clone()
                });
                match close_behavior {
                    CloseBehavior::MinimizeToTray => {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                    CloseBehavior::Ask => {
                        api.prevent_close();
                        let _ = window.emit("exit-confirm-requested", ());
                    }
                    CloseBehavior::Exit => {
                        if let Some(overlay) = window.app_handle().get_webview_window("toast-overlay") {
                            let _ = overlay.close();
                        }
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_downloads,
            commands::add_download,
            commands::pause_download,
            commands::resume_download,
            commands::cancel_download,
            commands::remove_download,
            commands::pause_all_downloads,
            commands::get_settings,
            commands::update_settings,
            commands::sync_toast_window,
            commands::focus_main_window,
            commands::hide_main_window,
            commands::quit_app,
            commands::get_disk_space,
            commands::open_extension_folder,
            commands::reset_settings,
            commands::execute_post_action,
            commands::update_download,
            commands::probe_url_info,
            commands::rename_download_file,
            commands::move_download_file,
            commands::delete_download_with_file,
            commands::verify_file_sha256,
            commands::check_engine_health,
            commands::update_ytdlp,
            commands::export_download_list,
            commands::import_urls_from_file,
            commands::open_diagnostics_folder,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Bolt DM");
}
