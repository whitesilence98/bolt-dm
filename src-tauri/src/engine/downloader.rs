use crate::engine::category::classify_filename;
use crate::engine::probe::{build_clean_headers, probe_url, send_with_redirects};
use crate::engine::stream::{download_stream, is_stream_url};
use crate::engine::ytdlp::{download_with_ytdlp, is_ytdlp_url};
use crate::engine::DownloadManager;
use crate::models::{DownloadStatus, DownloadTask, ProgressPayload, SegmentState};
use futures_util::StreamExt;
use reqwest::header::{HeaderValue, RANGE};
use reqwest::Method;
use std::collections::{HashSet, VecDeque};
use std::fs::{File, OpenOptions};
use std::os::windows::fs::FileExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::fs;
use tokio::io::AsyncWriteExt;
use tokio::sync::Mutex;
use tokio_util::sync::CancellationToken;

const MIN_STEAL_REMAINING: u64 = 512 * 1024; // 512 KB minimum remaining to split
const MIN_MULTIPART_SIZE: u64 = 1024 * 1024; // 1 MB threshold for multi-part
const WRITE_BUFFER_SIZE: usize = 512 * 1024; // 512 KB per-worker write buffer

/// Lock-free atomic segment state for the hot network loop.
struct AtomicSegment {
    id: usize,
    start: u64,
    end: AtomicU64,
    downloaded: AtomicU64, // exact bytes flushed to disk (for safe resume)
    received: AtomicU64,   // live bytes received from network (for smooth UI)
    done: AtomicBool,
}

impl AtomicSegment {
    fn from_state(s: &SegmentState) -> Self {
        Self {
            id: s.id,
            start: s.start,
            end: AtomicU64::new(s.end),
            downloaded: AtomicU64::new(s.downloaded),
            received: AtomicU64::new(s.downloaded),
            done: AtomicBool::new(s.done),
        }
    }

    fn to_state(&self) -> SegmentState {
        SegmentState {
            id: self.id,
            start: self.start,
            end: self.end.load(Ordering::Relaxed),
            downloaded: self.downloaded.load(Ordering::Relaxed),
            done: self.done.load(Ordering::Relaxed),
        }
    }

    fn to_live_state(&self) -> SegmentState {
        SegmentState {
            id: self.id,
            start: self.start,
            end: self.end.load(Ordering::Relaxed),
            downloaded: self.received.load(Ordering::Relaxed),
            done: self.done.load(Ordering::Relaxed),
        }
    }

    fn remaining(&self) -> u64 {
        let end = self.end.load(Ordering::Acquire);
        let dl = self.downloaded.load(Ordering::Relaxed);
        let total = if end >= self.start {
            end - self.start + 1
        } else {
            0
        };
        total.saturating_sub(dl)
    }

    fn current_offset(&self) -> u64 {
        self.start + self.downloaded.load(Ordering::Relaxed)
    }
}

struct SharedJobState {
    segments: Mutex<Vec<Arc<AtomicSegment>>>,
    active_ids: Mutex<HashSet<usize>>,
    next_seg_id: AtomicU64,
    total_downloaded: AtomicU64, // flushed to disk
    total_received: AtomicU64,   // live network bytes for smooth UI/speed
}

impl SharedJobState {
    async fn snapshot_segments(&self) -> Vec<SegmentState> {
        let segs = self.segments.lock().await;
        segs.iter().map(|s| s.to_state()).collect()
    }

    async fn snapshot_live_segments(&self) -> Vec<SegmentState> {
        let segs = self.segments.lock().await;
        segs.iter().map(|s| s.to_live_state()).collect()
    }
}

pub fn part_file_for(save_dir: &str, filename: &str) -> PathBuf {
    Path::new(save_dir)
        .join(".bolt-parts")
        .join(format!("{filename}.boltpart"))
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

fn emit_task(app: &AppHandle, task: &DownloadTask) {
    let _ = app.emit("download-progress", ProgressPayload { task: task.clone() });
}

fn write_all_at(file: &File, mut buf: &[u8], mut offset: u64) -> Result<(), String> {
    while !buf.is_empty() {
        let n = file
            .seek_write(buf, offset)
            .map_err(|e| format!("Disk write error: {e}"))?;
        if n == 0 {
            return Err("Disk write returned 0 bytes".to_string());
        }
        buf = &buf[n..];
        offset += n as u64;
    }
    Ok(())
}

pub fn spawn_download(app: AppHandle, manager: Arc<DownloadManager>, task_id: String) {
    let token = CancellationToken::new();
    let token_clone = token.clone();
    let manager_clone = manager.clone();
    let id_clone = task_id.clone();

    tokio::spawn(async move {
        {
            let mut tokens = manager_clone.tokens.lock().await;
            tokens.insert(id_clone.clone(), token_clone.clone());
        }

        let result = run_download(&app, &manager_clone, &id_clone, token_clone.clone()).await;

        {
            let mut tokens = manager_clone.tokens.lock().await;
            tokens.remove(&id_clone);
        }

        if let Err(err_msg) = result {
            let mut tasks = manager_clone.tasks.lock().await;
            if let Some(t) = tasks.iter_mut().find(|t| t.id == id_clone) {
                if t.status != DownloadStatus::Paused && t.status != DownloadStatus::Cancelled {
                    t.status = DownloadStatus::Error;
                    t.error = Some(err_msg);
                    t.speed_bps = 0;
                    emit_task(&app, t);
                }
            }
        }

        manager_clone.persist().await;
    });
}

async fn run_download(
    app: &AppHandle,
    manager: &Arc<DownloadManager>,
    task_id: &str,
    token: CancellationToken,
) -> Result<(), String> {
    // 0. Wait for a concurrent download slot
    loop {
        if token.is_cancelled() {
            return Ok(());
        }
        let max_conc = manager.settings.lock().await.max_concurrent_downloads.max(1);
        let active_count = {
            let tasks = manager.tasks.lock().await;
            tasks
                .iter()
                .filter(|t| {
                    t.id != task_id
                        && matches!(t.status, DownloadStatus::Probing | DownloadStatus::Downloading)
                })
                .count()
        };
        if active_count < max_conc {
            break;
        }
        tokio::select! {
            _ = token.cancelled() => return Ok(()),
            _ = tokio::time::sleep(Duration::from_millis(250)) => {}
        }
    }

    // 1. Load task snapshot
    let mut task = {
        let mut tasks = manager.tasks.lock().await;
        let t = tasks
            .iter_mut()
            .find(|t| t.id == task_id)
            .ok_or_else(|| "Task not found".to_string())?;
        t.error = None;
        if t.segments.is_empty() && t.total_size.is_none() {
            t.status = DownloadStatus::Probing;
        } else {
            t.status = DownloadStatus::Downloading;
        }
        emit_task(app, t);
        t.clone()
    };

    // 2. Route YouTube/social URLs (or explicit yt-dlp jobs) to yt-dlp
    if task.use_ytdlp || is_ytdlp_url(&task.url) {
        return download_with_ytdlp(app, manager, task, token).await;
    }

    // 3. Route HLS (.m3u8) / DASH (.mpd) streams to the stream downloader
    if is_stream_url(&task.url) {
        return download_stream(app, manager, task, token).await;
    }

    // 3. Probe if needed
    if task.segments.is_empty() && task.total_size.is_none() {
        let probe = probe_url(&manager.client, &task.url, &task.headers).await?;
        task.total_size = probe.total_size;
        task.supports_range = probe.supports_range;
        if task.filename.is_empty() {
            task.filename = probe.suggested_filename;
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

        if let Some(total) = task.total_size {
            if task.supports_range && total >= MIN_MULTIPART_SIZE && task.connections > 1 {
                let n = task.connections as u64;
                let chunk = total / n;
                for i in 0..n {
                    let start = i * chunk;
                    let end = if i == n - 1 {
                        total - 1
                    } else {
                        (i + 1) * chunk - 1
                    };
                    task.segments.push(SegmentState {
                        id: i as usize,
                        start,
                        end,
                        downloaded: 0,
                        done: false,
                    });
                }
            } else {
                task.segments.push(SegmentState {
                    id: 0,
                    start: 0,
                    end: total.saturating_sub(1),
                    downloaded: 0,
                    done: false,
                });
            }
        }

        task.status = DownloadStatus::Downloading;
        {
            let mut tasks = manager.tasks.lock().await;
            if let Some(t) = tasks.iter_mut().find(|t| t.id == task_id) {
                *t = task.clone();
                emit_task(app, t);
            }
        }
        manager.persist().await;
    }

    if token.is_cancelled() {
        return Ok(());
    }

    fs::create_dir_all(&task.save_dir)
        .await
        .map_err(|e| format!("Failed to create save dir: {e}"))?;

    // 3. Unknown total_size -> single-stream fallback
    let Some(total_size) = task.total_size else {
        return download_single_stream(app, manager, task, token).await;
    };

    // 4. Pre-allocate hidden .bolt-parts\<filename>.boltpart for zero-merge direct offset writes
    let part_path = part_file_for(&task.save_dir, &task.filename);
    if let Some(parts_dir) = part_path.parent() {
        let _ = fs::create_dir_all(parts_dir).await;
        hide_dir(parts_dir);
    }
    let shared_file = {
        let p = part_path.clone();
        tokio::task::spawn_blocking(move || -> Result<File, String> {
            let file = OpenOptions::new()
                .create(true)
                .read(true)
                .write(true)
                .open(&p)
                .map_err(|e| format!("Failed to open output file: {e}"))?;
            let meta = file.metadata().map_err(|e| e.to_string())?;
            if meta.len() != total_size {
                file.set_len(total_size)
                    .map_err(|e| format!("Failed to pre-allocate file: {e}"))?;
            }
            Ok(file)
        })
        .await
        .map_err(|e| format!("Pre-allocation task failed: {e}"))??
    };
    let shared_file = Arc::new(shared_file);

    let initial_downloaded: u64 = task.segments.iter().map(|s| s.downloaded).sum();
    let next_seg_id = task
        .segments
        .iter()
        .map(|s| s.id)
        .max()
        .map(|m| (m + 1) as u64)
        .unwrap_or(0);

    let atomic_segs: Vec<Arc<AtomicSegment>> = task
        .segments
        .iter()
        .map(|s| Arc::new(AtomicSegment::from_state(s)))
        .collect();

    let shared = Arc::new(SharedJobState {
        segments: Mutex::new(atomic_segs),
        active_ids: Mutex::new(HashSet::new()),
        next_seg_id: AtomicU64::new(next_seg_id),
        total_downloaded: AtomicU64::new(initial_downloaded),
        total_received: AtomicU64::new(initial_downloaded),
    });

    // Lock-free progress reporter with 1.5s rolling average speed
    let reporter_token = CancellationToken::new();
    let reporter_stop = reporter_token.clone();
    let shared_rep = shared.clone();
    let manager_rep = manager.clone();
    let app_rep = app.clone();
    let id_rep = task_id.to_string();

    let reporter_handle = tokio::spawn(async move {
        let mut samples: VecDeque<(Instant, u64)> = VecDeque::with_capacity(16);
        samples.push_back((Instant::now(), initial_downloaded));
        let mut interval = tokio::time::interval(Duration::from_millis(120));

        loop {
            tokio::select! {
                _ = reporter_stop.cancelled() => break,
                _ = interval.tick() => {
                    let total_rx = shared_rep.total_received.load(Ordering::Relaxed);
                    let segs = shared_rep.snapshot_live_segments().await;
                    let now = Instant::now();
                    samples.push_back((now, total_rx));

                    // Keep a 1.5-second sliding window for smooth speed/ETA
                    while samples.len() > 2
                        && now.duration_since(samples.front().unwrap().0) > Duration::from_millis(1500)
                    {
                        samples.pop_front();
                    }

                    let (old_time, old_bytes) = samples.front().copied().unwrap();
                    let dt = now.duration_since(old_time).as_secs_f64().max(0.1);
                    let speed = (total_rx.saturating_sub(old_bytes) as f64 / dt) as u64;

                    let mut tasks = manager_rep.tasks.lock().await;
                    if let Some(t) = tasks.iter_mut().find(|t| t.id == id_rep) {
                        if t.status == DownloadStatus::Downloading {
                            t.downloaded = total_rx;
                            t.speed_bps = speed;
                            t.segments = segs;
                            emit_task(&app_rep, t);
                        }
                    }
                }
            }
        }
    });

    // Spawn worker pool
    let worker_count = if task.supports_range {
        task.connections.clamp(1, 32)
    } else {
        1
    };

    let mut handles = Vec::with_capacity(worker_count);
    for _ in 0..worker_count {
        let client = manager.client.clone();
        let settings_ref = manager.settings.clone();
        let url = task.url.clone();
        let headers = task.headers.clone();
        let supports_range = task.supports_range;
        let file = shared_file.clone();
        let st = shared.clone();
        let tok = token.clone();

        handles.push(tokio::spawn(async move {
            worker_loop(
                client,
                settings_ref,
                worker_count,
                url,
                headers,
                supports_range,
                file,
                st,
                tok,
            )
            .await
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
                    first_err = Some(format!("Worker panicked: {e}"));
                }
            }
        }
    }

    reporter_token.cancel();
    let _ = reporter_handle.await;

    // Sync final segment state back into manager
    let final_segs = shared.snapshot_segments().await;
    let final_dl = shared.total_downloaded.load(Ordering::Relaxed);
    {
        let mut tasks = manager.tasks.lock().await;
        if let Some(t) = tasks.iter_mut().find(|t| t.id == task_id) {
            t.segments = final_segs;
            t.downloaded = final_dl;
            t.speed_bps = 0;
            emit_task(app, t);
        }
    }

    // Close file handle before rename
    drop(shared_file);

    if token.is_cancelled() {
        return Ok(());
    }

    if let Some(err) = first_err {
        return Err(err);
    }

    // 5. Instant atomic rename (.boltpart -> final filename) — ZERO merge time!
    let dest_path = Path::new(&task.save_dir).join(&task.filename);
    if dest_path.exists() {
        let _ = fs::remove_file(&dest_path).await;
    }
    fs::rename(&part_path, &dest_path)
        .await
        .map_err(|e| format!("Failed to finalize file: {e}"))?;

    {
        let mut tasks = manager.tasks.lock().await;
        if let Some(t) = tasks.iter_mut().find(|t| t.id == task_id) {
            t.status = DownloadStatus::Completed;
            t.speed_bps = 0;
            t.downloaded = total_size;
            emit_task(app, t);
        }
    }

    Ok(())
}

async fn worker_loop(
    client: reqwest::Client,
    settings: Arc<Mutex<crate::models::AppSettings>>,
    worker_count: usize,
    url: String,
    custom_headers: std::collections::HashMap<String, String>,
    supports_range: bool,
    file: Arc<File>,
    shared: Arc<SharedJobState>,
    token: CancellationToken,
) -> Result<(), String> {
    let mut write_buf = Vec::with_capacity(WRITE_BUFFER_SIZE);

    loop {
        if token.is_cancelled() {
            return Ok(());
        }

        // Claim an idle segment, or dynamically steal half of the largest active segment
        let claimed: Option<Arc<AtomicSegment>> = {
            let mut segs = shared.segments.lock().await;
            let mut active = shared.active_ids.lock().await;

            if let Some(seg) = segs
                .iter()
                .find(|s| !s.done.load(Ordering::Relaxed) && !active.contains(&s.id))
                .cloned()
            {
                active.insert(seg.id);
                Some(seg)
            } else if supports_range {
                // Dynamic work-stealing: find segment with largest remaining bytes
                let victim = segs
                    .iter()
                    .filter(|s| {
                        !s.done.load(Ordering::Relaxed)
                            && s.remaining() >= MIN_STEAL_REMAINING * 2
                    })
                    .max_by_key(|s| s.remaining())
                    .cloned();

                if let Some(v) = victim {
                    let cur = v.current_offset();
                    let end = v.end.load(Ordering::Acquire);
                    if end > cur + MIN_STEAL_REMAINING {
                        let mid = cur + (end - cur) / 2;
                        v.end.store(mid, Ordering::Release);

                        let new_id = shared.next_seg_id.fetch_add(1, Ordering::Relaxed) as usize;
                        let new_seg = Arc::new(AtomicSegment {
                            id: new_id,
                            start: mid + 1,
                            end: AtomicU64::new(end),
                            downloaded: AtomicU64::new(0),
                            received: AtomicU64::new(0),
                            done: AtomicBool::new(false),
                        });
                        segs.push(new_seg.clone());
                        active.insert(new_id);
                        Some(new_seg)
                    } else {
                        None
                    }
                } else {
                    None
                }
            } else {
                None
            }
        };

        let Some(seg) = claimed else {
            return Ok(());
        };

        let seg_id = seg.id;
        let res = download_segment(
            &client,
            &settings,
            worker_count,
            &url,
            &custom_headers,
            supports_range,
            &file,
            &shared,
            &seg,
            &mut write_buf,
            &token,
        )
        .await;

        {
            let mut active = shared.active_ids.lock().await;
            active.remove(&seg_id);
        }

        res?;
    }
}

async fn download_segment(
    client: &reqwest::Client,
    settings: &Arc<Mutex<crate::models::AppSettings>>,
    worker_count: usize,
    url: &str,
    custom_headers: &std::collections::HashMap<String, String>,
    supports_range: bool,
    file: &Arc<File>,
    shared: &Arc<SharedJobState>,
    seg: &Arc<AtomicSegment>,
    write_buf: &mut Vec<u8>,
    token: &CancellationToken,
) -> Result<(), String> {
    if seg.remaining() == 0 {
        seg.done.store(true, Ordering::Relaxed);
        return Ok(());
    }

    let start_offset = seg.current_offset();
    let end_offset = seg.end.load(Ordering::Acquire);

    let mut headers = build_clean_headers(custom_headers);
    if supports_range {
        let range_val = format!("bytes={start_offset}-{end_offset}");
        headers.insert(
            RANGE,
            HeaderValue::from_str(&range_val).map_err(|e| e.to_string())?,
        );
    }

    let resp = send_with_redirects(client, Method::GET, url, headers)
        .await
        .map_err(|e| format!("Segment {} request failed: {e}", seg.id))?;

    if !resp.status().is_success() && resp.status().as_u16() != 206 {
        return Err(format!("Segment {} HTTP {}", seg.id, resp.status()));
    }

    write_buf.clear();
    let mut buf_file_offset = start_offset;
    let mut stream = resp.bytes_stream();
    let mut rate_window_start = Instant::now();
    let mut rate_window_bytes: u64 = 0;

    while let Some(chunk_res) = tokio::select! {
        _ = token.cancelled() => {
            if !write_buf.is_empty() {
                let len = write_buf.len() as u64;
                let f = file.clone();
                let off = buf_file_offset;
                let data = std::mem::take(write_buf);
                tokio::task::block_in_place(|| write_all_at(&f, &data, off))?;
                seg.downloaded.fetch_add(len, Ordering::Relaxed);
                shared.total_downloaded.fetch_add(len, Ordering::Relaxed);
            }
            return Ok(());
        }
        item = stream.next() => item,
    } {
        let chunk =
            chunk_res.map_err(|e| format!("Stream error on segment {}: {e}", seg.id))?;

        // Lock-free remaining check (respects dynamic work-stealing!)
        let buffered = write_buf.len() as u64;
        let rem = seg.remaining().saturating_sub(buffered) as usize;
        if rem == 0 {
            break;
        }

        let to_take = chunk.len().min(rem);
        write_buf.extend_from_slice(&chunk[..to_take]);
        seg.received.fetch_add(to_take as u64, Ordering::Relaxed);
        shared
            .total_received
            .fetch_add(to_take as u64, Ordering::Relaxed);

        // Optional global speed limit (divided across active workers)
        let limit_kbps = settings.lock().await.speed_limit_kbps;
        if limit_kbps > 0 {
            rate_window_bytes += to_take as u64;
            let per_worker_bps = (limit_kbps * 1024) / (worker_count.max(1) as u64);
            let budget_100ms = (per_worker_bps / 10).max(4096);
            if rate_window_bytes >= budget_100ms {
                let elapsed = rate_window_start.elapsed();
                if elapsed < Duration::from_millis(100) {
                    let sleep_dur = Duration::from_millis(100) - elapsed;
                    tokio::select! {
                        _ = token.cancelled() => break,
                        _ = tokio::time::sleep(sleep_dur) => {}
                    }
                }
                rate_window_start = Instant::now();
                rate_window_bytes = 0;
            }
        }

        // Flush when buffer hits 512 KB or segment is complete
        if write_buf.len() >= WRITE_BUFFER_SIZE || to_take == rem {
            let len = write_buf.len() as u64;
            let f = file.clone();
            let off = buf_file_offset;
            tokio::task::block_in_place(|| write_all_at(&f, write_buf, off))?;
            write_buf.clear();
            buf_file_offset += len;

            seg.downloaded.fetch_add(len, Ordering::Relaxed);
            shared.total_downloaded.fetch_add(len, Ordering::Relaxed);

            if seg.remaining() == 0 {
                seg.done.store(true, Ordering::Relaxed);
                break;
            }
        }
    }

    // Flush any remaining buffered bytes
    if !write_buf.is_empty() {
        let len = write_buf.len() as u64;
        let f = file.clone();
        let off = buf_file_offset;
        tokio::task::block_in_place(|| write_all_at(&f, write_buf, off))?;
        write_buf.clear();
        seg.downloaded.fetch_add(len, Ordering::Relaxed);
        shared.total_downloaded.fetch_add(len, Ordering::Relaxed);
    }

    if seg.remaining() == 0 {
        seg.done.store(true, Ordering::Relaxed);
    }

    Ok(())
}

async fn download_single_stream(
    app: &AppHandle,
    manager: &Arc<DownloadManager>,
    task: DownloadTask,
    token: CancellationToken,
) -> Result<(), String> {
    let headers = build_clean_headers(&task.headers);
    let resp = send_with_redirects(&manager.client, Method::GET, &task.url, headers)
        .await
        .map_err(|e| format!("Download request failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Server returned HTTP {}", resp.status()));
    }

    let dest_path = Path::new(&task.save_dir).join(&task.filename);
    let mut file = fs::File::create(&dest_path)
        .await
        .map_err(|e| format!("Failed to create file: {e}"))?;

    let mut stream = resp.bytes_stream();
    let mut downloaded: u64 = 0;
    let mut last_bytes: u64 = 0;
    let mut last_emit = Instant::now();

    while let Some(chunk_res) = tokio::select! {
        _ = token.cancelled() => return Ok(()),
        item = stream.next() => item,
    } {
        let chunk = chunk_res.map_err(|e| format!("Stream error: {e}"))?;
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("Write error: {e}"))?;
        downloaded += chunk.len() as u64;

        if last_emit.elapsed() >= Duration::from_millis(150) {
            let dt = last_emit.elapsed().as_secs_f64().max(0.05);
            let speed = ((downloaded - last_bytes) as f64 / dt) as u64;
            last_bytes = downloaded;
            last_emit = Instant::now();

            let mut tasks = manager.tasks.lock().await;
            if let Some(t) = tasks.iter_mut().find(|t| t.id == task.id) {
                t.downloaded = downloaded;
                t.speed_bps = speed;
                emit_task(app, t);
            }
        }
    }

    file.flush().await.map_err(|e| format!("Flush error: {e}"))?;

    let mut tasks = manager.tasks.lock().await;
    if let Some(t) = tasks.iter_mut().find(|t| t.id == task.id) {
        t.downloaded = downloaded;
        t.total_size = Some(downloaded);
        t.speed_bps = 0;
        t.status = DownloadStatus::Completed;
        emit_task(app, t);
    }

    Ok(())
}
