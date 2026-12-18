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
    #[serde(default)]
    pub engine: String,
    #[serde(default)]
    pub duplicate_rule: String,
    #[serde(default)]
    pub start_mode: String,
    #[serde(default)]
    pub schedule_time: Option<String>,
    #[serde(default)]
    pub container: Option<String>,
    #[serde(default)]
    pub clip_start: Option<String>,
    #[serde(default)]
    pub clip_end: Option<String>,
    #[serde(default)]
    pub embed_subtitles: bool,
    #[serde(default)]
    pub strip_ts_headers: bool,
    #[serde(default)]
    pub speed_cap_kbps: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddDownloadRequest {
    pub url: String,
    pub filename: Option<String>,
    pub save_dir: Option<String>,
    pub connections: Option<usize>,
    pub headers: Option<HashMap<String, String>>,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub use_ytdlp: Option<bool>,
    #[serde(default)]
    pub quality: Option<String>,
    #[serde(default)]
    pub engine: Option<String>,
    #[serde(default)]
    pub duplicate_rule: Option<String>,
    #[serde(default)]
    pub start_mode: Option<String>,
    #[serde(default)]
    pub schedule_time: Option<String>,
    #[serde(default)]
    pub container: Option<String>,
    #[serde(default)]
    pub clip_start: Option<String>,
    #[serde(default)]
    pub clip_end: Option<String>,
    #[serde(default)]
    pub embed_subtitles: Option<bool>,
    #[serde(default)]
    pub strip_ts_headers: Option<bool>,
    #[serde(default)]
    pub speed_cap_kbps: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct DomainOverride {
    pub domain: String,
    pub max_threads: Option<usize>,
    pub save_dir: Option<String>,
    pub force_ytdlp: bool,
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
    // Bandwidth & Speed Limiter
    pub speed_limit_enabled: bool,
    pub scheduled_speed_limit_enabled: bool,
    pub scheduled_speed_start: String,
    pub scheduled_speed_end: String,
    pub scheduled_speed_limit_kbps: u64,
    pub max_retries_per_segment: u32,
    pub base_retry_delay_secs: u64,
    pub connect_timeout_secs: u64,
    // Proxy & TLS Transport
    pub proxy_mode: String,
    pub proxy_host: String,
    pub proxy_port: u16,
    pub proxy_username: String,
    pub proxy_password: String,
    pub http_transport_profile: String,
    pub max_redirect_hops: usize,
    // Temp Buffer & Disk Guard
    pub temp_buffer_dir: String,
    pub low_disk_auto_pause: bool,
    pub low_disk_threshold_gb: u64,
    pub preallocate_disk_space: bool,
    // Media & Stream Engine
    pub ytdlp_path: String,
    pub ffmpeg_path: String,
    pub hls_fragment_workers: usize,
    pub auto_mux_av: bool,
    pub sw_in_page_bridge: bool,
    // Site Rules & Domain Exclusions
    pub ignored_domains: Vec<String>,
    pub domain_overrides: Vec<DomainOverride>,
    // Post-Download & Queue Actions
    pub post_all_downloads_action: String,
    pub auto_cleanup_completed: bool,
    pub auto_cleanup_days: u32,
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
            intercept_extensions: "iso, zip, tar.gz, tar.xz, 7z, mp4, mkv, m3u8, mpd, ts, exe, dmg, pdf, bin".to_string(),
            min_capture_size_kb: 2048,
            speed_limit_enabled: false,
            scheduled_speed_limit_enabled: false,
            scheduled_speed_start: "09:00".to_string(),
            scheduled_speed_end: "18:00".to_string(),
            scheduled_speed_limit_kbps: 5120,
            max_retries_per_segment: 5,
            base_retry_delay_secs: 2,
            connect_timeout_secs: 15,
            proxy_mode: "system".to_string(),
            proxy_host: String::new(),
            proxy_port: 8080,
            proxy_username: String::new(),
            proxy_password: String::new(),
            http_transport_profile: "reqwest".to_string(),
            max_redirect_hops: 8,
            temp_buffer_dir: String::new(),
            low_disk_auto_pause: true,
            low_disk_threshold_gb: 2,
            preallocate_disk_space: false,
            ytdlp_path: String::new(),
            ffmpeg_path: String::new(),
            hls_fragment_workers: 8,
            auto_mux_av: true,
            sw_in_page_bridge: true,
            ignored_domains: vec!["localhost".to_string(), "127.0.0.1".to_string()],
            domain_overrides: Vec::new(),
            post_all_downloads_action: "none".to_string(),
            auto_cleanup_completed: false,
            auto_cleanup_days: 30,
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
