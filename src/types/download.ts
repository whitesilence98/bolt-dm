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
}

export interface AddDownloadRequest {
  url: string;
  filename?: string;
  save_dir?: string;
  connections?: number;
  headers?: Record<string, string>;
}

export type CloseBehavior = "minimize_to_tray" | "exit";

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
}

export interface ProgressPayload {
  task: DownloadTask;
}
