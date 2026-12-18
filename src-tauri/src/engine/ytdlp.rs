use crate::engine::category::classify_filename;
use crate::engine::tools::{ensure_ffmpeg, ensure_ytdlp};
use crate::engine::DownloadManager;
use crate::models::{DownloadStatus, DownloadTask, ProgressPayload};
use std::path::Path;
use std::process::Stdio;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::fs;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio_util::sync::CancellationToken;
use url::Url;

const YTDLP_HOSTS: &[&str] = &[
    "youtube.com",
    "youtu.be",
    "music.youtube.com",
    "tiktok.com",
    "instagram.com",
    "facebook.com",
    "fb.watch",
    "twitter.com",
    "x.com",
    "vimeo.com",
    "twitch.tv",
    "bilibili.com",
    "dailymotion.com",
    "soundcloud.com",
    "reddit.com",
];

pub fn is_ytdlp_url(raw_url: &str) -> bool {
    let Ok(parsed) = Url::parse(raw_url) else {
        return false;
    };
    let Some(host) = parsed.host_str() else {
        return false;
    };
    let lower = host.to_ascii_lowercase();
    YTDLP_HOSTS
        .iter()
        .any(|h| lower == *h || lower.ends_with(&format!(".{h}")))
}

fn emit_task(app: &AppHandle, task: &DownloadTask) {
    let _ = app.emit(
        "download-progress",
        ProgressPayload { task: task.clone() },
    );
}

fn parse_size_bytes(raw: &str) -> Option<u64> {
    let s = raw.trim().trim_start_matches('~');
    let split_idx = s
        .find(|c: char| !c.is_ascii_digit() && c != '.')
        .unwrap_or(s.len());
    let num: f64 = s[..split_idx].parse().ok()?;
    let unit = s[split_idx..].trim().to_ascii_lowercase();
    let mult = match unit.as_str() {
        "b" | "" => 1.0,
        "kb" | "kib" => 1024.0,
        "mb" | "mib" => 1024.0 * 1024.0,
        "gb" | "gib" => 1024.0 * 1024.0 * 1024.0,
        "tb" | "tib" => 1024.0 * 1024.0 * 1024.0 * 1024.0,
        _ => return None,
    };
    Some((num * mult) as u64)
}

/// Parses structured `BOLT_PROG|downloaded|total|total_est|speed` or fallback `[download]` lines.
fn parse_progress_line(line: &str) -> Option<(Option<u64>, Option<u64>, u64)> {
    let trimmed = line.trim();
    if let Some(rest) = trimmed.strip_prefix("BOLT_PROG|") {
        let parts: Vec<&str> = rest.split('|').collect();
        if parts.len() >= 4 {
            let parse_num = |s: &str| -> Option<u64> {
                let v = s.trim();
                if v.is_empty() || v == "NA" || v == "None" {
                    return None;
                }
                v.parse::<f64>().ok().filter(|n| n.is_finite() && *n >= 0.0).map(|n| n as u64)
            };
            let dl = parse_num(parts[0]);
            let total = parse_num(parts[1]).or_else(|| parse_num(parts[2]));
            let speed = parse_num(parts[3]).unwrap_or(0);
            if dl.is_some() || total.is_some() || speed > 0 {
                return Some((dl, total, speed));
            }
        }
        return None;
    }

    let rest = trimmed.strip_prefix("[download]")?.trim();
    let pct_idx = rest.find('%')?;
    let pct: f64 = rest[..pct_idx].trim().parse().ok()?;

    let mut total: Option<u64> = None;
    if let Some(of_idx) = rest.find(" of ") {
        let after_of = rest[of_idx + 4..].trim_start().trim_start_matches('~').trim_start();
        let token = after_of.split_whitespace().next().unwrap_or("");
        total = parse_size_bytes(token);
    }

    let mut speed_bps: u64 = 0;
    if let Some(at_idx) = rest.find(" at ") {
        let after_at = rest[at_idx + 4..].trim_start();
        let token = after_at.split_whitespace().next().unwrap_or("");
        let clean = token.trim_end_matches("/s");
        speed_bps = parse_size_bytes(clean).unwrap_or(0);
    }

    let downloaded = total.map(|t| ((t as f64) * (pct / 100.0)) as u64);
    Some((downloaded, total, speed_bps))
}

pub async fn download_with_ytdlp(
    app: &AppHandle,
    manager: &Arc<DownloadManager>,
    mut task: DownloadTask,
    token: CancellationToken,
) -> Result<(), String> {
    if task.filename.is_empty() {
        task.filename = "video.mp4".to_string();
    }

    // Ensure managed yt-dlp.exe + ffmpeg.exe are available in %APPDATA%\bolt-dm\bin\
    let ytdlp_bin = ensure_ytdlp(&manager.client).await?;
    let ffmpeg_bin = ensure_ffmpeg(&manager.client).await.ok();

    let (cat_key, subfolder) = classify_filename(&task.filename);
    task.category = cat_key.to_string();
    let (auto_cat, default_dir) = {
        let s = manager.settings.lock().await;
        (s.auto_categorize, s.default_save_dir.clone())
    };
    if auto_cat && !task.custom_save_dir {
        task.save_dir = Path::new(&default_dir)
            .join(subfolder)
            .to_string_lossy()
            .to_string();
    }

    fs::create_dir_all(&task.save_dir)
        .await
        .map_err(|e| format!("Failed to create save dir: {e}"))?;

    task.status = DownloadStatus::Downloading;
    {
        let mut tasks = manager.tasks.lock().await;
        if let Some(t) = tasks.iter_mut().find(|t| t.id == task.id) {
            *t = task.clone();
            emit_task(app, t);
        }
    }
    manager.persist().await;

    let out_template = Path::new(&task.save_dir)
        .join("%(title).100s [%(id)s].%(ext)s")
        .to_string_lossy()
        .to_string();

    let mut cmd = Command::new(&ytdlp_bin);
    cmd.env("PYTHONUNBUFFERED", "1");
    cmd.args([
        "--newline",
        "--progress",
        "--progress-template",
        "download:BOLT_PROG|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s",
        "--no-playlist",
        "--force-overwrites",
    ]);

    if let Some(ref ff_path) = ffmpeg_bin {
        if let Some(ff_dir) = ff_path.parent().filter(|p| !p.as_os_str().is_empty()) {
            cmd.args(["--ffmpeg-location", &ff_dir.to_string_lossy()]);
        }
    }

    let quality = task.quality.as_deref().unwrap_or("best").trim().to_ascii_lowercase();
    if quality == "audio" {
        cmd.args(["-f", "ba/b", "-x", "--audio-format", "mp3"]);
    } else if let Ok(h) = quality.parse::<u32>() {
        let fmt = format!("bv*[height<={h}]+ba/b[height<={h}]/b");
        cmd.args(["-f", &fmt, "--merge-output-format", "mp4"]);
    } else {
        cmd.args(["-f", "bv*+ba/b", "--merge-output-format", "mp4"]);
    }

    cmd.args(["-o", &out_template]);

    let is_youtube = Url::parse(&task.url)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_ascii_lowercase()))
        .map(|h| h.contains("youtube.com") || h == "youtu.be")
        .unwrap_or(false);

    // YouTube works best with yt-dlp's built-in InnerTube client headers;
    // passing raw browser Cookie/User-Agent headers via --add-header breaks YouTube auth.
    if !is_youtube {
        if let Some(referer) = task.headers.get("Referer") {
            cmd.args(["--referer", referer]);
        }
        if let Some(ua) = task.headers.get("User-Agent") {
            cmd.args(["--user-agent", ua]);
        }
        if let Some(cookie) = task.headers.get("Cookie") {
            cmd.args(["--add-header", &format!("Cookie: {cookie}")]);
        }
    }

    cmd.arg(&task.url);
    cmd.stdout(Stdio::piped());
    cmd.stderr(Stdio::piped());

    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd.spawn().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            "yt-dlp not found on PATH. Install it (e.g. `winget install yt-dlp.yt-dlp`) to download YouTube/social videos.".to_string()
        } else {
            format!("Failed to start yt-dlp: {e}")
        }
    })?;

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Failed to capture yt-dlp stdout".to_string())?;
    let stderr = child.stderr.take();
    let stderr_handle = tokio::spawn(async move {
        let mut last_err = String::new();
        if let Some(err_stream) = stderr {
            let mut err_lines = BufReader::new(err_stream).lines();
            while let Ok(Some(l)) = err_lines.next_line().await {
                let t = l.trim();
                if !t.is_empty() {
                    last_err = t.to_string();
                }
            }
        }
        last_err
    });
    let mut reader = BufReader::new(stdout).lines();

    let mut final_dest: Option<String> = None;

    loop {
        tokio::select! {
            _ = token.cancelled() => {
                let _ = child.kill().await;
                return Ok(());
            }
            line_res = reader.next_line() => {
                match line_res {
                    Ok(Some(line)) => {
                        let trimmed = line.trim();
                        if let Some(rest) = trimmed.strip_prefix("[download] Destination:") {
                            let dest = rest.trim().to_string();
                            if let Some(name) = Path::new(&dest).file_name().and_then(|n| n.to_str()) {
                                let mut tasks = manager.tasks.lock().await;
                                if let Some(t) = tasks.iter_mut().find(|t| t.id == task.id) {
                                    t.filename = name.to_string();
                                    emit_task(app, t);
                                }
                            }
                            final_dest = Some(dest);
                        } else if let Some(rest) = trimmed.strip_prefix("[Merger] Merging formats into \"") {
                            let dest = rest.trim_end_matches('"').to_string();
                            let mut tasks = manager.tasks.lock().await;
                            if let Some(t) = tasks.iter_mut().find(|t| t.id == task.id) {
                                t.status = DownloadStatus::Merging;
                                t.speed_bps = 0;
                                if let Some(name) = Path::new(&dest).file_name().and_then(|n| n.to_str()) {
                                    t.filename = name.to_string();
                                }
                                emit_task(app, t);
                            }
                            final_dest = Some(dest);
                        } else if let Some((dl, total, speed)) = parse_progress_line(trimmed) {
                            let mut tasks = manager.tasks.lock().await;
                            if let Some(t) = tasks.iter_mut().find(|t| t.id == task.id) {
                                if let Some(d) = dl {
                                    t.downloaded = d;
                                }
                                if let Some(tot) = total {
                                    t.total_size = Some(tot);
                                }
                                t.speed_bps = speed;
                                emit_task(app, t);
                            }
                        }
                    }
                    Ok(None) => break,
                    Err(_) => break,
                }
            }
        }
    }

    let status = child
        .wait()
        .await
        .map_err(|e| format!("yt-dlp process error: {e}"))?;
    let stderr_msg = stderr_handle.await.unwrap_or_default();

    if token.is_cancelled() {
        return Ok(());
    }

    if !status.success() {
        if !stderr_msg.is_empty() {
            return Err(stderr_msg);
        }
        return Err(format!("yt-dlp exited with status {status}"));
    }

    let final_size = if let Some(ref dest) = final_dest {
        fs::metadata(dest).await.ok().map(|m| m.len())
    } else {
        None
    };

    {
        let mut tasks = manager.tasks.lock().await;
        if let Some(t) = tasks.iter_mut().find(|t| t.id == task.id) {
            t.status = DownloadStatus::Completed;
            t.speed_bps = 0;
            if let Some(sz) = final_size {
                t.downloaded = sz;
                t.total_size = Some(sz);
            } else if let Some(tot) = t.total_size {
                t.downloaded = tot;
            }
            emit_task(app, t);
        }
    }

    Ok(())
}
