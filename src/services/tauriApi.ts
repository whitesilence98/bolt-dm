import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { revealItemInDir, openPath } from "@tauri-apps/plugin-opener";
import type {
  AddDownloadRequest,
  AppSettings,
  DownloadTask,
  ProgressPayload,
} from "../types/download";
import type { AppNotification, NotificationActionType } from "../types/notification";

export const api = {
  listDownloads: () => invoke<DownloadTask[]>("list_downloads"),
  addDownload: (req: AddDownloadRequest) =>
    invoke<DownloadTask>("add_download", { req }),
  pauseDownload: (id: string) => invoke<void>("pause_download", { id }),
  resumeDownload: (id: string) => invoke<void>("resume_download", { id }),
  cancelDownload: (id: string) => invoke<void>("cancel_download", { id }),
  removeDownload: (id: string) => invoke<void>("remove_download", { id }),
  pauseAllDownloads: () => invoke<void>("pause_all_downloads"),
  getSettings: () => invoke<AppSettings>("get_settings"),
  updateSettings: (settings: AppSettings) =>
    invoke<AppSettings>("update_settings", { settings }),
  resetSettings: () => invoke<AppSettings>("reset_settings"),
  executePostAction: (action: string) => invoke<void>("execute_post_action", { action }),
  getDiskSpace: (path: string) =>
    invoke<{ total_bytes: number; free_bytes: number }>("get_disk_space", { path }),
  openExtensionFolder: () => invoke<void>("open_extension_folder"),

  pickFolder: async (defaultPath?: string): Promise<string | null> => {
    const selected = await open({
      directory: true,
      multiple: false,
      defaultPath,
    });
    return typeof selected === "string" ? selected : null;
  },

  revealFile: (fullPath: string) => revealItemInDir(fullPath),
  openFile: (fullPath: string) => openPath(fullPath),

  onProgress: (cb: (task: DownloadTask) => void): Promise<UnlistenFn> =>
    listen<ProgressPayload>("download-progress", (event) => {
      cb(event.payload.task);
    }),

  syncToastWindow: (visible: boolean, height: number) =>
    invoke<void>("sync_toast_window", { visible, height }),

  focusMainWindow: () => invoke<void>("focus_main_window"),
  hideMainWindow: () => invoke<void>("hide_main_window"),
  quitApp: () => invoke<void>("quit_app"),

  onExitConfirmRequested: (cb: () => void): Promise<UnlistenFn> =>
    listen<void>("exit-confirm-requested", () => cb()),

  emitToastSync: (toasts: AppNotification[]) =>
    emitTo("toast-overlay", "toast-sync", toasts),

  onToastSync: (cb: (toasts: AppNotification[]) => void): Promise<UnlistenFn> =>
    listen<AppNotification[]>("toast-sync", (event) => cb(event.payload)),

  emitToastDismiss: (id: string) =>
    emitTo("main", "toast-dismiss", id),

  onToastDismiss: (cb: (id: string) => void): Promise<UnlistenFn> =>
    listen<string>("toast-dismiss", (event) => cb(event.payload)),

  emitToastAction: (payload: {
    notification: AppNotification;
    action: NotificationActionType;
  }) => emitTo("main", "toast-action", payload),

  onToastAction: (
    cb: (payload: {
      notification: AppNotification;
      action: NotificationActionType;
    }) => void
  ): Promise<UnlistenFn> =>
    listen<{ notification: AppNotification; action: NotificationActionType }>(
      "toast-action",
      (event) => cb(event.payload)
    ),
};
