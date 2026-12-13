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
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct ProgressPayload {
    pub task: DownloadTask,
}
