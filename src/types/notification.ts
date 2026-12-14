export type NotificationCategory = "transfer" | "error" | "system";

export type NotificationTone = "primary" | "success" | "error" | "warning";

export type NotificationActionType =
  | "view_in_queue"
  | "pause"
  | "resume"
  | "open_folder"
  | "retry"
  | "copy_link"
  | "open_settings"
  | "cancel_post_action";

export interface NotificationAction {
  label: string;
  type: NotificationActionType;
  variant: "primary" | "success" | "error" | "warning" | "secondary";
}

export interface AppNotification {
  id: string;
  category: NotificationCategory;
  tone: NotificationTone;
  /** Short uppercase badge header on toast, e.g. "TRANSFER COMPLETE" */
  badge: string;
  /** Primary line on toast & event log */
  title: string;
  /** Monospace metadata line on toast */
  meta: string;
  /** Monospace metadata line on event log (falls back to meta if omitted) */
  logMeta?: string;
  /** Unix ms timestamp */
  timestamp: number;
  read: boolean;
  /** Associated download task ID if applicable */
  taskId?: string;
  /** Associated file path (save_dir\filename) for Open Folder */
  filePath?: string;
  /** Associated URL for Copy Link */
  url?: string;
  /** Contextual buttons shown on the toast */
  actions?: NotificationAction[];
  /** Quick icon action in the Event Log row */
  logAction?: {
    type: NotificationActionType;
    icon: string;
    label: string;
    tone?: "primary" | "muted";
  };
  /** Optional static status tag on right of Event Log row (e.g. "OK") */
  logStatusTag?: string;
}

export interface NotificationPrefs {
  os: boolean;
  sound: boolean;
}
