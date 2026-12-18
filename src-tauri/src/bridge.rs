use crate::engine::downloader::spawn_download;
use crate::engine::probe::sanitize_filename;
use crate::engine::DownloadManager;
use crate::models::{DownloadStatus, DownloadTask, ProgressPayload};
use chrono::Utc;
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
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
