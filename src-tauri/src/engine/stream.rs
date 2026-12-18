use crate::engine::category::classify_filename;
use crate::engine::probe::{build_clean_headers, send_with_redirects};
use crate::engine::tools::ensure_ffmpeg;
use crate::engine::DownloadManager;
use crate::models::{DownloadStatus, DownloadTask, ProgressPayload};
use reqwest::{Client, Method};
use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::fs;
use tokio::io::AsyncWriteExt;
use tokio::sync::Semaphore;
use tokio_util::sync::CancellationToken;
use url::Url;

pub fn is_stream_url(raw_url: &str) -> bool {
    if let Ok(parsed) = Url::parse(raw_url) {
        let lower = parsed.path().to_ascii_lowercase();
        return lower.ends_with(".m3u8") || lower.ends_with(".mpd");
    }
    let lower = raw_url.to_ascii_lowercase();
    lower.contains(".m3u8") || lower.contains(".mpd")
}

fn emit_task(app: &AppHandle, task: &DownloadTask) {
    let _ = app.emit(
        "download-progress",
        ProgressPayload { task: task.clone() },
    );
}

#[cfg(windows)]
fn hide_dir(path: &Path) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let _ = std::process::Command::new("attrib")
        .args(["+h", &path.to_string_lossy()])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
}

#[cfg(not(windows))]
fn hide_dir(_path: &Path) {}

struct StreamPlan {
    video_urls: Vec<String>,
    audio_urls: Vec<String>,
    is_fmp4: bool,
}

fn resolve_url(base: &Url, rel: &str) -> Result<String, String> {
    base.join(rel.trim())
        .map(|u| u.to_string())
        .map_err(|e| format!("Invalid segment URL '{rel}': {e}"))
}

fn extract_attr<'a>(line: &'a str, key: &str) -> Option<&'a str> {
    let needle = format!("{key}=");
    let idx = line.find(&needle)?;
    let rest = &line[idx + needle.len()..];
    if let Some(stripped) = rest.strip_prefix('"') {
        let end = stripped.find('"')?;
        Some(&stripped[..end])
    } else {
        let end = rest.find(',').unwrap_or(rest.len());
        Some(rest[..end].trim())
    }
}

async fn fetch_text(
    client: &Client,
    url: &str,
    headers: &HashMap<String, String>,
) -> Result<(String, Url), String> {
    let resp = send_with_redirects(client, Method::GET, url, build_clean_headers(headers))
        .await
        .map_err(|e| format!("Failed to fetch manifest: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Manifest returned HTTP {}", resp.status()));
    }

    let final_url = resp.url().clone();
    let text = resp
        .text()
        .await
        .map_err(|e| format!("Failed to read manifest body: {e}"))?;
    Ok((text, final_url))
}

async fn parse_hls(
    client: &Client,
    manifest_text: &str,
    base_url: &Url,
    headers: &HashMap<String, String>,
    target_height: Option<u32>,
) -> Result<StreamPlan, String> {
    // Check if this is a master playlist containing #EXT-X-STREAM-INF variants
    if manifest_text.contains("#EXT-X-STREAM-INF") {
        let mut variants: Vec<(u32, u64, String)> = Vec::new();
        let mut pending: Option<(u32, u64)> = None;

        for raw_line in manifest_text.lines() {
            let line = raw_line.trim();
            if line.starts_with("#EXT-X-STREAM-INF:") {
                let bw = extract_attr(line, "BANDWIDTH")
                    .and_then(|s| s.parse::<u64>().ok())
                    .unwrap_or(1);
                let height = extract_attr(line, "RESOLUTION")
                    .and_then(|r| r.split('x').nth(1))
                    .and_then(|h| h.parse::<u32>().ok())
                    .unwrap_or(0);
                pending = Some((height, bw));
            } else if !line.is_empty() && !line.starts_with('#') {
                if let Some((height, bw)) = pending.take() {
                    variants.push((height, bw, line.to_string()));
                }
            }
        }

        let chosen = if let Some(max_h) = target_height {
            variants
                .iter()
                .filter(|(h, _, _)| *h > 0 && *h <= max_h)
                .max_by_key(|(h, bw, _)| (*h, *bw))
                .or_else(|| variants.iter().min_by_key(|(h, _, _)| h.abs_diff(max_h)))
        } else {
            variants.iter().max_by_key(|(h, bw, _)| (*h, *bw))
        };

        let variant_rel = chosen
            .map(|(_, _, u)| u.clone())
            .ok_or_else(|| "No playable variant found in HLS master playlist".to_string())?;
        let variant_url = resolve_url(base_url, &variant_rel)?;
        let (media_text, media_base) = fetch_text(client, &variant_url, headers).await?;
        return parse_hls_media(&media_text, &media_base);
    }

    parse_hls_media(manifest_text, base_url)
}

fn parse_hls_media(text: &str, base_url: &Url) -> Result<StreamPlan, String> {
    let mut urls = Vec::new();
    let mut is_fmp4 = false;

    for raw_line in text.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        if line.starts_with("#EXT-X-KEY:") {
            if let Some(method) = extract_attr(line, "METHOD") {
                if !method.eq_ignore_ascii_case("NONE") {
                    return Err(format!("Encrypted HLS stream ({method}) is not supported"));
                }
            }
            continue;
        }
        if line.starts_with("#EXT-X-MAP:") {
            if let Some(uri) = extract_attr(line, "URI") {
                urls.push(resolve_url(base_url, uri)?);
                is_fmp4 = true;
            }
            continue;
        }
        if line.starts_with('#') {
            continue;
        }
        let resolved = resolve_url(base_url, line)?;
        if resolved.to_ascii_lowercase().contains(".m4s")
            || resolved.to_ascii_lowercase().contains(".mp4")
        {
            is_fmp4 = true;
        }
        urls.push(resolved);
    }

    if urls.is_empty() {
        return Err("HLS playlist contains no media segments".to_string());
    }

    Ok(StreamPlan {
        video_urls: urls,
        audio_urls: Vec::new(),
        is_fmp4,
    })
}

fn xml_attr<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let needle = format!("{name}=\"");
    let idx = tag.find(&needle)?;
    let rest = &tag[idx + needle.len()..];
    let end = rest.find('"')?;
    Some(&rest[..end])
}

fn xml_blocks<'a>(xml: &'a str, tag: &str) -> Vec<&'a str> {
    let open = format!("<{tag}");
    let close = format!("</{tag}>");
    let mut out = Vec::new();
    let mut cursor = 0;
    while let Some(start_rel) = xml[cursor..].find(&open) {
        let start = cursor + start_rel;
        if let Some(end_rel) = xml[start..].find(&close) {
            let end = start + end_rel + close.len();
            out.push(&xml[start..end]);
            cursor = end;
        } else {
            break;
        }
    }
    out
}

fn expand_dash_template(template: &str, rep_id: &str, number: Option<u64>, time: Option<u64>) -> String {
    let mut out = template.replace("$RepresentationID$", rep_id);
    if let Some(n) = number {
        out = out.replace("$Number$", &n.to_string());
        // Handle $Number%05d$ style padding
        while let Some(start) = out.find("$Number%") {
            if let Some(end_rel) = out[start + 8..].find('$') {
                let fmt = &out[start + 8..start + 8 + end_rel];
                let width: usize = fmt
                    .trim_end_matches('d')
                    .parse()
                    .unwrap_or(0);
                let formatted = if width > 0 {
                    format!("{n:0width$}")
                } else {
                    n.to_string()
                };
                out.replace_range(start..start + 8 + end_rel + 1, &formatted);
            } else {
                break;
            }
        }
    }
    if let Some(t) = time {
        out = out.replace("$Time$", &t.to_string());
    }
    out
}

fn extract_dash_rep_urls(
    adaptation: &str,
    rep: &str,
    base_url: &Url,
) -> Result<Vec<String>, String> {
    let rep_id = xml_attr(rep, "id").unwrap_or("0");

    // Check BaseURL inside rep or adaptation
    let mut effective_base = base_url.clone();
    for scope in [adaptation, rep] {
        if let Some(b_start) = scope.find("<BaseURL>") {
            if let Some(b_end) = scope[b_start + 9..].find("</BaseURL>") {
                let raw_base = scope[b_start + 9..b_start + 9 + b_end].trim();
                if let Ok(joined) = effective_base.join(raw_base) {
                    effective_base = joined;
                }
            }
        }
    }

    let mut urls = Vec::new();

    // 1. SegmentList
    if rep.contains("<SegmentList") || adaptation.contains("<SegmentList") {
        let scope = if rep.contains("<SegmentList") { rep } else { adaptation };
        if let Some(init_idx) = scope.find("<Initialization") {
            let tag_end = scope[init_idx..].find('>').map(|i| init_idx + i + 1).unwrap_or(scope.len());
            if let Some(src) = xml_attr(&scope[init_idx..tag_end], "sourceURL") {
                urls.push(resolve_url(&effective_base, src)?);
            }
        }
        let mut cursor = 0;
        while let Some(rel) = scope[cursor..].find("<SegmentURL") {
            let start = cursor + rel;
            let end = scope[start..].find('>').map(|i| start + i + 1).unwrap_or(scope.len());
            if let Some(media) = xml_attr(&scope[start..end], "media") {
                urls.push(resolve_url(&effective_base, media)?);
            }
            cursor = end;
        }
        if !urls.is_empty() {
            return Ok(urls);
        }
    }

    // 2. SegmentTemplate
    let tmpl_scope = if rep.contains("<SegmentTemplate") {
        Some(rep)
    } else if adaptation.contains("<SegmentTemplate") {
        Some(adaptation)
    } else {
        None
    };

    if let Some(scope) = tmpl_scope {
        let t_start = scope.find("<SegmentTemplate").unwrap();
        let t_tag_end = scope[t_start..].find('>').map(|i| t_start + i + 1).unwrap_or(scope.len());
        let header_tag = &scope[t_start..t_tag_end];

        if let Some(init_tmpl) = xml_attr(header_tag, "initialization") {
            let expanded = expand_dash_template(init_tmpl, rep_id, None, None);
            urls.push(resolve_url(&effective_base, &expanded)?);
        }

        if let Some(media_tmpl) = xml_attr(header_tag, "media") {
            let start_num: u64 = xml_attr(header_tag, "startNumber")
                .and_then(|s| s.parse().ok())
                .unwrap_or(1);

            if let Some(tl_start) = scope.find("<SegmentTimeline>") {
                let tl_end = scope[tl_start..]
                    .find("</SegmentTimeline>")
                    .map(|i| tl_start + i)
                    .unwrap_or(scope.len());
                let tl = &scope[tl_start..tl_end];

                let mut cur_time: u64 = 0;
                let mut cur_num: u64 = start_num;
                let mut cursor = 0;

                while let Some(rel) = tl[cursor..].find("<S ") {
                    let s_start = cursor + rel;
                    let s_end = tl[s_start..].find('>').map(|i| s_start + i + 1).unwrap_or(tl.len());
                    let s_tag = &tl[s_start..s_end];

                    if let Some(t) = xml_attr(s_tag, "t").and_then(|v| v.parse::<u64>().ok()) {
                        cur_time = t;
                    }
                    let d = xml_attr(s_tag, "d").and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
                    let r: i64 = xml_attr(s_tag, "r").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
                    let count = if r < 0 { 1 } else { (r + 1) as u64 };

                    for _ in 0..count {
                        let expanded = expand_dash_template(media_tmpl, rep_id, Some(cur_num), Some(cur_time));
                        urls.push(resolve_url(&effective_base, &expanded)?);
                        cur_num += 1;
                        cur_time = cur_time.saturating_add(d);
                    }
                    cursor = s_end;
                }
            }
        }
    }

    // 3. Direct BaseURL-only representation
    if urls.is_empty() && effective_base != *base_url {
        urls.push(effective_base.to_string());
    }

    Ok(urls)
}

fn parse_dash(manifest_text: &str, base_url: &Url, target_height: Option<u32>) -> Result<StreamPlan, String> {
    let adaptations = xml_blocks(manifest_text, "AdaptationSet");
    let mut video_variants: Vec<(u32, u64, Vec<String>)> = Vec::new();
    let mut best_audio: (u64, Vec<String>) = (0, Vec::new());

    for adapt in adaptations {
        let adapt_header = adapt.split('>').next().unwrap_or("");
        let mime = xml_attr(adapt_header, "mimeType").unwrap_or("");
        let content_type = xml_attr(adapt_header, "contentType").unwrap_or("");
        let is_audio = mime.starts_with("audio/") || content_type == "audio";
        let is_video = mime.starts_with("video/") || content_type == "video" || !is_audio;

        for rep in xml_blocks(adapt, "Representation") {
            let rep_header = rep.split('>').next().unwrap_or("");
            let rep_mime = xml_attr(rep_header, "mimeType").unwrap_or(mime);
            let rep_is_audio = is_audio || rep_mime.starts_with("audio/");
            let bw = xml_attr(rep_header, "bandwidth")
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(1);
            let height = xml_attr(rep_header, "height")
                .and_then(|s| s.parse::<u32>().ok())
                .unwrap_or(0);

            if let Ok(urls) = extract_dash_rep_urls(adapt, rep, base_url) {
                if urls.is_empty() {
                    continue;
                }
                if rep_is_audio {
                    if best_audio.1.is_empty() || bw > best_audio.0 {
                        best_audio = (bw, urls);
                    }
                } else if is_video {
                    video_variants.push((height, bw, urls));
                }
            }
        }
    }

    let chosen_video = if let Some(max_h) = target_height {
        video_variants
            .iter()
            .filter(|(h, _, _)| *h > 0 && *h <= max_h)
            .max_by_key(|(h, bw, _)| (*h, *bw))
            .or_else(|| video_variants.iter().min_by_key(|(h, _, _)| h.abs_diff(max_h)))
    } else {
        video_variants.iter().max_by_key(|(h, bw, _)| (*h, *bw))
    };

    let best_video_urls = chosen_video.map(|(_, _, u)| u.clone()).unwrap_or_default();

    if best_video_urls.is_empty() && best_audio.1.is_empty() {
        return Err("DASH manifest contains no downloadable segments".to_string());
    }

    if best_video_urls.is_empty() {
        return Ok(StreamPlan {
            video_urls: best_audio.1,
            audio_urls: Vec::new(),
            is_fmp4: true,
        });
    }

    Ok(StreamPlan {
        video_urls: best_video_urls,
        audio_urls: best_audio.1,
        is_fmp4: true,
    })
}

async fn download_segment_list(
    client: &Client,
    headers: &HashMap<String, String>,
    urls: &[String],
    out_dir: &Path,
    prefix: &str,
    concurrency: usize,
    total_bytes: &Arc<AtomicU64>,
    completed_segs: &Arc<AtomicUsize>,
    token: &CancellationToken,
) -> Result<Vec<PathBuf>, String> {
    let sem = Arc::new(Semaphore::new(concurrency.clamp(1, 16)));
    let mut handles = Vec::with_capacity(urls.len());
    let mut paths = Vec::with_capacity(urls.len());

    for (idx, seg_url) in urls.iter().enumerate() {
        let seg_path = out_dir.join(format!("{prefix}_{idx:06}.seg"));
        paths.push(seg_path.clone());

        let permit = tokio::select! {
            _ = token.cancelled() => return Ok(paths),
            p = sem.clone().acquire_owned() => p.map_err(|e| format!("Semaphore error: {e}"))?,
        };

        let client_c = client.clone();
        let headers_c = headers.clone();
        let url_c = seg_url.clone();
        let bytes_c = total_bytes.clone();
        let done_c = completed_segs.clone();
        let tok_c = token.clone();

        handles.push(tokio::spawn(async move {
            let _permit = permit;
            if tok_c.is_cancelled() {
                return Ok(());
            }

            let mut last_err = String::new();
            for attempt in 0..3 {
                if tok_c.is_cancelled() {
                    return Ok(());
                }
                let res = send_with_redirects(
                    &client_c,
                    Method::GET,
                    &url_c,
                    build_clean_headers(&headers_c),
                )
                .await;
                match res {
                    Ok(resp) if resp.status().is_success() => match resp.bytes().await {
                        Ok(data) => {
                            fs::write(&seg_path, &data)
                                .await
                                .map_err(|e| format!("Failed to write segment {idx}: {e}"))?;
                            bytes_c.fetch_add(data.len() as u64, Ordering::Relaxed);
                            done_c.fetch_add(1, Ordering::Relaxed);
                            return Ok(());
                        }
                        Err(e) => last_err = format!("Segment {idx} read error: {e}"),
                    },
                    Ok(resp) => last_err = format!("Segment {idx} HTTP {}", resp.status()),
                    Err(e) => last_err = format!("Segment {idx} request error: {e}"),
                }
                if attempt < 2 {
                    tokio::time::sleep(Duration::from_millis(400 * (attempt + 1) as u64)).await;
                }
            }
            Err(last_err)
        }));
    }

    let mut first_err: Option<String> = None;
    for h in handles {
        match h.await {
            Ok(Ok(())) => {}
            Ok(Err(e)) => {
                if first_err.is_none() {
                    first_err = Some(e);
                }
            }
            Err(e) => {
                if first_err.is_none() {
                    first_err = Some(format!("Segment worker panicked: {e}"));
                }
            }
        }
    }

    if let Some(err) = first_err {
        return Err(err);
    }
    Ok(paths)
}

async fn concat_files(parts: &[PathBuf], dest: &Path) -> Result<u64, String> {
    let mut out = fs::File::create(dest)
        .await
        .map_err(|e| format!("Failed to create output file: {e}"))?;
    let mut total: u64 = 0;
    for p in parts {
        let data = fs::read(p)
            .await
            .map_err(|e| format!("Failed to read segment {}: {e}", p.display()))?;
        out.write_all(&data)
            .await
            .map_err(|e| format!("Failed to write merged output: {e}"))?;
        total += data.len() as u64;
    }
    out.flush()
        .await
        .map_err(|e| format!("Failed to flush merged output: {e}"))?;
    Ok(total)
}

fn run_ffmpeg(ffmpeg_bin: &Path, args: &[String]) -> bool {
    let mut cmd = std::process::Command::new(ffmpeg_bin);
    cmd.args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.output().map(|o| o.status.success()).unwrap_or(false)
}

pub async fn download_stream(
    app: &AppHandle,
    manager: &Arc<DownloadManager>,
    mut task: DownloadTask,
    token: CancellationToken,
) -> Result<(), String> {
    // 1. Fetch & parse manifest
    let (manifest_text, final_url) = fetch_text(&manager.client, &task.url, &task.headers).await?;
    let is_hls = final_url.path().to_ascii_lowercase().ends_with(".m3u8")
        || manifest_text.trim_start().starts_with("#EXTM3U");
    let target_height = task
        .quality
        .as_deref()
        .and_then(|q| q.trim().parse::<u32>().ok());

    let plan = if is_hls {
        parse_hls(&manager.client, &manifest_text, &final_url, &task.headers, target_height).await?
    } else {
        parse_dash(&manifest_text, &final_url, target_height)?
    };

    // Normalize filename to .mp4
    if task.filename.is_empty() {
        task.filename = "video.mp4".to_string();
    } else {
        let lower = task.filename.to_ascii_lowercase();
        if lower.ends_with(".m3u8") || lower.ends_with(".mpd") {
            let stem = Path::new(&task.filename)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("video");
            task.filename = format!("{stem}.mp4");
        }
    }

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

    task.status = DownloadStatus::Downloading;
    {
        let mut tasks = manager.tasks.lock().await;
        if let Some(t) = tasks.iter_mut().find(|t| t.id == task.id) {
            *t = task.clone();
            emit_task(app, t);
        }
    }
    manager.persist().await;

    fs::create_dir_all(&task.save_dir)
        .await
        .map_err(|e| format!("Failed to create save dir: {e}"))?;

    let parts_root = Path::new(&task.save_dir).join(".bolt-parts");
    let work_dir = parts_root.join(format!("{}-stream", task.id));
    fs::create_dir_all(&work_dir)
        .await
        .map_err(|e| format!("Failed to create stream temp dir: {e}"))?;
    hide_dir(&parts_root);

    let total_segs = plan.video_urls.len() + plan.audio_urls.len();
    let total_bytes = Arc::new(AtomicU64::new(0));
    let completed_segs = Arc::new(AtomicUsize::new(0));

    // Progress reporter
    let rep_token = CancellationToken::new();
    let rep_stop = rep_token.clone();
    let bytes_rep = total_bytes.clone();
    let done_rep = completed_segs.clone();
    let mgr_rep = manager.clone();
    let app_rep = app.clone();
    let id_rep = task.id.clone();

    let reporter = tokio::spawn(async move {
        let mut samples: VecDeque<(Instant, u64)> = VecDeque::with_capacity(16);
        samples.push_back((Instant::now(), 0));
        let mut interval = tokio::time::interval(Duration::from_millis(150));

        loop {
            tokio::select! {
                _ = rep_stop.cancelled() => break,
                _ = interval.tick() => {
                    let dl = bytes_rep.load(Ordering::Relaxed);
                    let done = done_rep.load(Ordering::Relaxed);
                    let now = Instant::now();
                    samples.push_back((now, dl));
                    while samples.len() > 2
                        && now.duration_since(samples.front().unwrap().0) > Duration::from_millis(1500)
                    {
                        samples.pop_front();
                    }
                    let (old_t, old_b) = samples.front().copied().unwrap();
                    let dt = now.duration_since(old_t).as_secs_f64().max(0.1);
                    let speed = (dl.saturating_sub(old_b) as f64 / dt) as u64;

                    let est_total = if done > 0 && dl > 0 {
                        Some(((dl as f64 / done as f64) * total_segs as f64) as u64)
                    } else {
                        None
                    };

                    let mut tasks = mgr_rep.tasks.lock().await;
                    if let Some(t) = tasks.iter_mut().find(|t| t.id == id_rep) {
                        if t.status == DownloadStatus::Downloading {
                            t.downloaded = dl;
                            t.total_size = est_total;
                            t.speed_bps = speed;
                            emit_task(&app_rep, t);
                        }
                    }
                }
            }
        }
    });

    // 2. Download segments concurrently
    let video_parts = download_segment_list(
        &manager.client,
        &task.headers,
        &plan.video_urls,
        &work_dir,
        "v",
        task.connections,
        &total_bytes,
        &completed_segs,
        &token,
    )
    .await;

    let audio_parts = if video_parts.is_ok() && !plan.audio_urls.is_empty() && !token.is_cancelled() {
        download_segment_list(
            &manager.client,
            &task.headers,
            &plan.audio_urls,
            &work_dir,
            "a",
            task.connections,
            &total_bytes,
            &completed_segs,
            &token,
        )
        .await
    } else {
        Ok(Vec::new())
    };

    rep_token.cancel();
    let _ = reporter.await;

    if token.is_cancelled() {
        let _ = fs::remove_dir_all(&work_dir).await;
        return Ok(());
    }

    let video_parts = video_parts?;
    let audio_parts = audio_parts?;

    // 3. Merge / mux
    {
        let mut tasks = manager.tasks.lock().await;
        if let Some(t) = tasks.iter_mut().find(|t| t.id == task.id) {
            t.status = DownloadStatus::Merging;
            t.speed_bps = 0;
            emit_task(app, t);
        }
    }

    let dest_path = Path::new(&task.save_dir).join(&task.filename);
    if dest_path.exists() {
        let _ = fs::remove_file(&dest_path).await;
    }

    let raw_video = work_dir.join(if plan.is_fmp4 { "video.mp4" } else { "video.ts" });
    concat_files(&video_parts, &raw_video).await?;

    let ffmpeg_bin = ensure_ffmpeg(&manager.client).await.ok();

    let muxed = if let Some(ff) = ffmpeg_bin {
        if !audio_parts.is_empty() {
            let raw_audio = work_dir.join("audio.m4a");
            concat_files(&audio_parts, &raw_audio).await?;
            let args = vec![
                "-y".to_string(),
                "-i".to_string(),
                raw_video.to_string_lossy().to_string(),
                "-i".to_string(),
                raw_audio.to_string_lossy().to_string(),
                "-c".to_string(),
                "copy".to_string(),
                "-movflags".to_string(),
                "+faststart".to_string(),
                dest_path.to_string_lossy().to_string(),
            ];
            tokio::task::spawn_blocking(move || run_ffmpeg(&ff, &args))
                .await
                .unwrap_or(false)
        } else {
            let args = vec![
                "-y".to_string(),
                "-i".to_string(),
                raw_video.to_string_lossy().to_string(),
                "-c".to_string(),
                "copy".to_string(),
                "-movflags".to_string(),
                "+faststart".to_string(),
                dest_path.to_string_lossy().to_string(),
            ];
            tokio::task::spawn_blocking(move || run_ffmpeg(&ff, &args))
                .await
                .unwrap_or(false)
        }
    } else {
        false
    };

    // Fallback when ffmpeg is not installed on PATH: move concatenated stream directly
    if !muxed {
        fs::rename(&raw_video, &dest_path)
            .await
            .map_err(|e| format!("Failed to finalize stream file: {e}"))?;
    }

    let final_size = fs::metadata(&dest_path)
        .await
        .map(|m| m.len())
        .unwrap_or_else(|_| total_bytes.load(Ordering::Relaxed));

    let _ = fs::remove_dir_all(&work_dir).await;

    {
        let mut tasks = manager.tasks.lock().await;
        if let Some(t) = tasks.iter_mut().find(|t| t.id == task.id) {
            t.status = DownloadStatus::Completed;
            t.downloaded = final_size;
            t.total_size = Some(final_size);
            t.speed_bps = 0;
            emit_task(app, t);
        }
    }

    Ok(())
}
