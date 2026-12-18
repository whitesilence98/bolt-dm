import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import { revealItemInDir, openPath } from "@tauri-apps/plugin-opener";
import type {
  AddDownloadRequest,
  AppSettings,
  DownloadTask,
  EngineHealthResult,
  ProbeUrlResult,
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
  updateDownload: (id: string, req: AddDownloadRequest) =>
    invoke<DownloadTask>("update_download", { id, req }),
  probeUrlInfo: (url: string, headers?: Record<string, string>) =>
    invoke<ProbeUrlResult>("probe_url_info", { url, headers }),
  renameDownloadFile: (id: string, newName: string) =>
    invoke<DownloadTask>("rename_download_file", { id, newName }),
  moveDownloadFile: (id: string, newDir: string) =>
    invoke<DownloadTask>("move_download_file", { id, newDir }),
  deleteDownloadWithFile: (id: string) =>
    invoke<void>("delete_download_with_file", { id }),
  verifyFileSha256: (path: string) => invoke<string>("verify_file_sha256", { path }),
  checkEngineHealth: () => invoke<EngineHealthResult>("check_engine_health"),
  updateYtdlp: () => invoke<string>("update_ytdlp"),
  exportDownloadList: (path: string) => invoke<number>("export_download_list", { path }),
  importUrlsFromFile: (path: string) => invoke<string[]>("import_urls_from_file", { path }),
  openDiagnosticsFolder: () => invoke<void>("open_diagnostics_folder"),

  pickFolder: async (defaultPath?: string): Promise<string | null> => {
    const selected = await open({
      directory: true,
      multiple: false,
      defaultPath,
    });
    return typeof selected === "string" ? selected : null;
  },

  pickFile: async (
    filters?: Array<{ name: string; extensions: string[] }>
  ): Promise<string | null> => {
    const selected = await open({
      directory: false,
      multiple: false,
      filters,
    });
    return typeof selected === "string" ? selected : null;
  },

  saveFile: async (
    defaultPath?: string,
    filters?: Array<{ name: string; extensions: string[] }>
  ): Promise<string | null> => {
    const selected = await save({
      defaultPath,
      filters,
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

  onOpenSettingsRequested: (cb: () => void): Promise<UnlistenFn> =>
    listen<void>("open-settings-requested", () => cb()),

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
