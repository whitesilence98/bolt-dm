use crate::engine::downloader::spawn_download;
use crate::engine::probe::sanitize_filename;
use crate::engine::DownloadManager;
use crate::models::{DownloadStatus, DownloadTask, ProgressPayload};
use chrono::Utc;
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use uuid::Uuid;

pub const BRIDGE_ADDR: &str = "127.0.0.1:17890";

#[derive(Debug, Deserialize)]
struct BridgeDownloadRequest {
    url: String,
    filename: Option<String>,
    cookies: Option<String>,
    referer: Option<String>,
    user_agent: Option<String>,
    #[serde(default)]
    headers: HashMap<String, String>,
    #[serde(default)]
    use_ytdlp: bool,
    quality: Option<String>,
}

pub fn start_bridge(app: AppHandle, manager: Arc<DownloadManager>) {
    tauri::async_runtime::spawn(async move {
        let Ok(listener) = TcpListener::bind(BRIDGE_ADDR).await else {
            return;
        };

        loop {
            if let Ok((stream, _)) = listener.accept().await {
                let app_c = app.clone();
                let mgr_c = manager.clone();
                tokio::spawn(async move {
                    let _ = handle_connection(stream, app_c, mgr_c).await;
                });
            }
        }
    });
}

async fn handle_connection(
    mut stream: TcpStream,
    app: AppHandle,
    manager: Arc<DownloadManager>,
) -> Result<(), String> {
    let mut buf = vec![0u8; 64 * 1024];
    let n = stream.read(&mut buf).await.map_err(|e| e.to_string())?;
    if n == 0 {
        return Ok(());
    }

    let raw = String::from_utf8_lossy(&buf[..n]);
    let mut lines = raw.lines();
    let req_line = lines.next().unwrap_or("");
    let parts: Vec<&str> = req_line.split_whitespace().collect();
    if parts.len() < 2 {
        return write_response(&mut stream, 400, r#"{"ok":false,"error":"bad request"}"#).await;
    }

    let method = parts[0];
    let path = parts[1];

    // CORS preflight
    if method == "OPTIONS" {
        return write_response(&mut stream, 204, "").await;
    }

    // Health check
    if method == "GET" && path == "/health" {
        return write_response(&mut stream, 200, r#"{"ok":true,"app":"bolt-dm"}"#).await;
    }

    // Extension config sync endpoint
    if method == "GET" && path == "/config" {
        let s = manager.settings.lock().await.clone();
        let payload = serde_json::json!({
            "ok": true,
            "intercept_extensions": s.intercept_extensions,
            "min_capture_size_kb": s.min_capture_size_kb,
            "ignored_domains": s.ignored_domains,
            "domain_overrides": s.domain_overrides,
            "sw_in_page_bridge": s.sw_in_page_bridge,
        });
        return write_response(&mut stream, 200, &payload.to_string()).await;
    }

    // Focus main window (or open Settings)
    if method == "POST" && (path == "/focus" || path == "/open-settings") {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.show();
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
        if path == "/open-settings" {
            let _ = app.emit("open-settings-requested", ());
        }
        return write_response(&mut stream, 200, r#"{"ok":true}"#).await;
    }

    // Sync paused/ignored domain from extension
    if method == "POST" && path == "/ignore-domain" {
        let body = raw
            .split_once("\r\n\r\n")
            .or_else(|| raw.split_once("\n\n"))
            .map(|(_, b)| b.trim())
            .unwrap_or("");
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(body) {
            if let Some(domain) = v.get("domain").and_then(|d| d.as_str()) {
                let paused = v.get("paused").and_then(|p| p.as_bool()).unwrap_or(true);
                let clean = domain.trim().to_lowercase();
                if !clean.is_empty() {
                    let mut s = manager.settings.lock().await;
                    if paused {
                        if !s.ignored_domains.iter().any(|d| d == &clean) {
                            s.ignored_domains.push(clean);
                        }
                    } else {
                        s.ignored_domains.retain(|d| d != &clean);
                    }
                    let _ = crate::storage::save_settings(&s);
                }
            }
        }
        return write_response(&mut stream, 200, r#"{"ok":true}"#).await;
    }

    // Receive download from Chrome extension
    if method == "POST" && path == "/download" {
        let body = raw
            .split_once("\r\n\r\n")
            .or_else(|| raw.split_once("\n\n"))
            .map(|(_, b)| b.trim())
            .unwrap_or("");

        let req: BridgeDownloadRequest = match serde_json::from_str(body) {
            Ok(r) => r,
            Err(e) => {
                let msg = format!(r#"{{"ok":false,"error":"invalid json: {e}"}}"#);
                return write_response(&mut stream, 400, &msg).await;
            }
        };

        let url = req.url.trim().to_string();
        if url.is_empty() {
            return write_response(&mut stream, 400, r#"{"ok":false,"error":"empty url"}"#).await;
        }

        let settings = manager.settings.lock().await.clone();
        let mut headers = req.headers;
        let has_key = |map: &HashMap<String, String>, needle: &str| {
            map.keys().any(|k| k.eq_ignore_ascii_case(needle))
        };
        if !has_key(&headers, "cookie") {
            if let Some(c) = req.cookies.filter(|s| !s.trim().is_empty()) {
                headers.insert("Cookie".to_string(), c);
            }
        }
        if !has_key(&headers, "referer") {
            if let Some(r) = req.referer.filter(|s| !s.trim().is_empty()) {
                headers.insert("Referer".to_string(), r);
            }
        }
        if !has_key(&headers, "user-agent") {
            if let Some(ua) = req.user_agent.filter(|s| !s.trim().is_empty()) {
                headers.insert("User-Agent".to_string(), ua);
            }
        }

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
            save_dir: settings.default_save_dir,
            total_size: None,
            downloaded: 0,
            speed_bps: 0,
            connections: settings.default_connections.clamp(1, 32),
            supports_range: false,
            status: DownloadStatus::Queued,
            error: None,
            segments: Vec::new(),
            headers,
            created_at: Utc::now().to_rfc3339(),
            category,
            custom_save_dir: false,
            use_ytdlp: req.use_ytdlp,
            quality: req.quality,
            engine: if req.use_ytdlp { "ytdlp".to_string() } else { "auto".to_string() },
            duplicate_rule: "rename".to_string(),
            start_mode: "now".to_string(),
            schedule_time: None,
            container: None,
            clip_start: None,
            clip_end: None,
            embed_subtitles: false,
            strip_ts_headers: false,
            speed_cap_kbps: 0,
        };

        {
            let mut tasks = manager.tasks.lock().await;
            tasks.insert(0, task.clone());
        }
        manager.persist().await;
        let _ = app.emit("download-progress", ProgressPayload { task: task.clone() });

        spawn_download(app, manager, task.id.clone());

        let resp_body = format!(r#"{{"ok":true,"id":"{}"}}"#, task.id);
        return write_response(&mut stream, 200, &resp_body).await;
    }

    write_response(&mut stream, 404, r#"{"ok":false,"error":"not found"}"#).await
}

async fn write_response(stream: &mut TcpStream, status: u16, body: &str) -> Result<(), String> {
    let reason = match status {
        200 => "OK",
        204 => "No Content",
        400 => "Bad Request",
        404 => "Not Found",
        _ => "Error",
    };
    let resp = format!(
        "HTTP/1.1 {status} {reason}\r\n\
         Content-Type: application/json\r\n\
         Access-Control-Allow-Origin: *\r\n\
         Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n\
         Access-Control-Allow-Headers: Content-Type\r\n\
         Content-Length: {}\r\n\
         Connection: close\r\n\r\n\
         {body}",
        body.len()
    );
    stream
        .write_all(resp.as_bytes())
        .await
        .map_err(|e| e.to_string())
}
