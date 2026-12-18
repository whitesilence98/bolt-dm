use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum DownloadStatus {
    Queued,
    Probing,
    Downloading,
    Merging,
    Paused,
    Completed,
    Error,
    Cancelled,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SegmentState {
    pub id: usize,
    pub start: u64,
    pub end: u64,        // inclusive byte offset
    pub downloaded: u64, // bytes written to this segment's temp file
    pub done: bool,
}

impl SegmentState {
    pub fn total(&self) -> u64 {
        if self.end >= self.start {
            self.end - self.start + 1
        } else {
            0
        }
    }

    pub fn remaining(&self) -> u64 {
        self.total().saturating_sub(self.downloaded)
    }

    pub fn current_offset(&self) -> u64 {
        self.start + self.downloaded
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadTask {
    pub id: String,
    pub url: String,
    pub filename: String,
    pub save_dir: String,
    pub total_size: Option<u64>,
    pub downloaded: u64,
    pub speed_bps: u64,
    pub connections: usize,
    pub supports_range: bool,
    pub status: DownloadStatus,
    pub error: Option<String>,
    pub segments: Vec<SegmentState>,
    pub headers: HashMap<String, String>,
    pub created_at: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub custom_save_dir: bool,
    #[serde(default)]
    pub use_ytdlp: bool,
    #[serde(default)]
    pub quality: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddDownloadRequest {
    pub url: String,
    pub filename: Option<String>,
    pub save_dir: Option<String>,
    pub connections: Option<usize>,
    pub headers: Option<HashMap<String, String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum CloseBehavior {
    MinimizeToTray,
    Exit,
    Ask,
}

impl Default for CloseBehavior {
    fn default() -> Self {
        Self::MinimizeToTray
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AppSettings {
    pub default_save_dir: String,
    pub default_connections: usize,
    pub max_concurrent_downloads: usize,
    pub speed_limit_kbps: u64,
    pub user_agent: String,
    pub launch_on_startup: bool,
    pub start_minimized: bool,
    pub close_behavior: CloseBehavior,
    pub auto_resume_on_start: bool,
    pub auto_categorize: bool,
    pub notify_on_complete: bool,
    pub notify_on_error: bool,
    pub notify_on_paused: bool,
    pub notify_os: bool,
    pub notify_sound: bool,
    pub nightly_schedule_enabled: bool,
    pub nightly_start: String,
    pub nightly_end: String,
    pub nightly_post_action: String,
    pub clipboard_monitor: bool,
    pub min_chunk_size_mb: u64,
    pub work_stealing: bool,
    pub auto_verify_sha256: bool,
    pub intercept_extensions: String,
    pub min_capture_size_kb: u64,
}

impl Default for AppSettings {
    fn default() -> Self {
        let default_dir = dirs::download_dir()
            .or_else(dirs::home_dir)
            .unwrap_or_else(|| std::path::PathBuf::from("."))
            .to_string_lossy()
            .to_string();

        Self {
            default_save_dir: default_dir,
            default_connections: 8,
            max_concurrent_downloads: 3,
            speed_limit_kbps: 0,
            user_agent: "BoltDM/0.1 (Multi-Part Downloader)".to_string(),
            launch_on_startup: false,
            start_minimized: false,
            close_behavior: CloseBehavior::MinimizeToTray,
            auto_resume_on_start: false,
            auto_categorize: true,
            notify_on_complete: true,
            notify_on_error: true,
            notify_on_paused: false,
            notify_os: true,
            notify_sound: true,
            nightly_schedule_enabled: false,
            nightly_start: "02:00".to_string(),
            nightly_end: "06:00".to_string(),
            nightly_post_action: "notify".to_string(),
            clipboard_monitor: true,
            min_chunk_size_mb: 4,
            work_stealing: true,
            auto_verify_sha256: true,
            intercept_extensions: "iso, zip, tar.gz, tar.xz, 7z, mp4, mkv, exe, dmg, pdf, bin".to_string(),
            min_capture_size_kb: 2048,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct ProgressPayload {
    pub task: DownloadTask,
}

#[derive(Debug, Clone, Serialize)]
pub struct DiskSpace {
    pub total_bytes: u64,
    pub free_bytes: u64,
}
