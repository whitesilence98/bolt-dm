import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { revealItemInDir, openPath } from "@tauri-apps/plugin-opener";
import type {
  AddDownloadRequest,
  AppSettings,
  DownloadTask,
  ProgressPayload,
} from "../types/download";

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
};
