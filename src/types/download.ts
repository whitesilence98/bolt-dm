export type DownloadStatus =
  | "queued"
  | "probing"
  | "downloading"
  | "merging"
  | "paused"
  | "completed"
  | "error"
  | "cancelled";

export interface SegmentState {
  id: number;
  start: number;
  end: number;
  downloaded: number;
  done: boolean;
}

export interface DownloadTask {
  id: string;
  url: string;
  filename: string;
  save_dir: string;
  total_size: number | null;
  downloaded: number;
  speed_bps: number;
  connections: number;
  supports_range: boolean;
  status: DownloadStatus;
  error: string | null;
  segments: SegmentState[];
  headers: Record<string, string>;
  created_at: string;
  category?: string;
  custom_save_dir?: boolean;
  use_ytdlp?: boolean;
  quality?: string | null;
  engine?: string;
  duplicate_rule?: string;
  start_mode?: string;
  schedule_time?: string | null;
  container?: string | null;
  clip_start?: string | null;
  clip_end?: string | null;
  embed_subtitles?: boolean;
  strip_ts_headers?: boolean;
  speed_cap_kbps?: number;
}

export interface AddDownloadRequest {
  url: string;
  filename?: string;
  save_dir?: string;
  connections?: number;
  headers?: Record<string, string>;
  category?: string;
  use_ytdlp?: boolean;
  quality?: string;
  engine?: string;
  duplicate_rule?: string;
  start_mode?: string;
  schedule_time?: string;
  container?: string;
  clip_start?: string;
  clip_end?: string;
  embed_subtitles?: boolean;
  strip_ts_headers?: boolean;
  speed_cap_kbps?: number;
}

export interface DomainOverride {
  domain: string;
  max_threads?: number | null;
  save_dir?: string | null;
  force_ytdlp: boolean;
}

export interface ProbeUrlResult {
  filename: string;
  total_size: number | null;
  supports_range: boolean;
  content_type: string | null;
}

export interface EngineHealthResult {
  ytdlp_version: string | null;
  ffmpeg_version: string | null;
  bridge_addr: string;
  bridge_ok: boolean;
}

export type CloseBehavior = "minimize_to_tray" | "exit" | "ask";

export interface AppSettings {
  default_save_dir: string;
  default_connections: number;
  max_concurrent_downloads: number;
  speed_limit_kbps: number;
  user_agent: string;
  launch_on_startup: boolean;
  start_minimized: boolean;
  close_behavior: CloseBehavior;
  auto_resume_on_start: boolean;
  auto_categorize: boolean;
  notify_on_complete: boolean;
  notify_on_error: boolean;
  notify_on_paused: boolean;
  notify_os: boolean;
  notify_sound: boolean;
  nightly_schedule_enabled: boolean;
  nightly_start: string;
  nightly_end: string;
  nightly_post_action: "none" | "notify" | "sleep" | "shutdown";
  clipboard_monitor: boolean;
  min_chunk_size_mb: number;
  work_stealing: boolean;
  auto_verify_sha256: boolean;
  intercept_extensions: string;
  min_capture_size_kb: number;
  // Bandwidth & Speed Limiter
  speed_limit_enabled: boolean;
  scheduled_speed_limit_enabled: boolean;
  scheduled_speed_start: string;
  scheduled_speed_end: string;
  scheduled_speed_limit_kbps: number;
  max_retries_per_segment: number;
  base_retry_delay_secs: number;
  connect_timeout_secs: number;
  // Proxy & TLS Transport
  proxy_mode: "system" | "direct" | "custom";
  proxy_host: string;
  proxy_port: number;
  proxy_username: string;
  proxy_password: string;
  http_transport_profile: "reqwest" | "browser";
  max_redirect_hops: number;
  // Temp Buffer & Disk Guard
  temp_buffer_dir: string;
  low_disk_auto_pause: boolean;
  low_disk_threshold_gb: number;
  preallocate_disk_space: boolean;
  // Media & Stream Engine
  ytdlp_path: string;
  ffmpeg_path: string;
  hls_fragment_workers: number;
  auto_mux_av: boolean;
  sw_in_page_bridge: boolean;
  // Site Rules & Domain Exclusions
  ignored_domains: string[];
  domain_overrides: DomainOverride[];
  // Post-Download & Queue Actions
  post_all_downloads_action: "none" | "sound" | "sleep" | "hibernate" | "shutdown";
  auto_cleanup_completed: boolean;
  auto_cleanup_days: number;
}

export interface ProgressPayload {
  task: DownloadTask;
}
