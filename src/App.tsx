import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AddDownloadModal } from "./components/AddDownloadModal";
import { ExitConfirmModal } from "./components/ExitConfirmModal";
import { Icon } from "./components/Icon";
import { Inspector } from "./components/Inspector";
import { NotificationDrawer } from "./components/NotificationDrawer";
import { SettingsPage } from "./components/SettingsPage";
import { Sidebar, type CategoryKey, type Counts, type View } from "./components/Sidebar";
import { TopBar, type ColumnKey, type RowDensity, type SortKey, type TopBarMenuActions } from "./components/TopBar";
import { TransferTable } from "./components/TransferTable";
import {
  AboutModal,
  BatchAddModal,
  EngineHealthModal,
  RenameModal,
  ShortcutsModal,
} from "./components/UtilityModals";
import { useNotifications } from "./hooks/useNotifications";
import { api } from "./services/tauriApi";
import type {
  AddDownloadRequest,
  AppSettings,
  DownloadStatus,
  DownloadTask,
} from "./types/download";
import type { AppNotification, NotificationActionType } from "./types/notification";
import { formatSize } from "./utils/format";

const APP_NAME = "Bolt DM";
const BRIDGE_HEALTH = "http://127.0.0.1:17890/health";

const IS_ACTIVE = ["downloading", "probing", "merging"];
const IS_FAILED = ["error", "cancelled"];

/** Whether `now` falls inside the [start, end) HH:MM window, wrapping past midnight if end < start. */
function isWithinWindow(start: string, end: string, now: Date): boolean {
  const toMin = (s: string) => {
    const [h, m] = s.split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const cur = now.getHours() * 60 + now.getMinutes();
  const a = toMin(start);
  const b = toMin(end);
  return a <= b ? cur >= a && cur < b : cur >= a || cur < b;
}

interface History {
  total: number[];
  byId: Record<string, number[]>;
}

export const App: React.FC = () => {
  const [tasks, setTasks] = useState<DownloadTask[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [view, setView] = useState<View>("all");
  const [showAdd, setShowAdd] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [omni, setOmni] = useState("");
  const [omniErr, setOmniErr] = useState(false);
  const [search, setSearch] = useState("");
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [showDiskWidget, setShowDiskWidget] = useState(true);
  const [sortBy, setSortBy] = useState<SortKey>("date");
  const [rowDensity, setRowDensity] = useState<RowDensity>("comfortable");
  const [settingsScrollTarget, setSettingsScrollTarget] = useState<string | null>(null);
  const [editTask, setEditTask] = useState<DownloadTask | null>(null);
  const [showBatchAdd, setShowBatchAdd] = useState(false);
  const [showHealth, setShowHealth] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [renameTask, setRenameTask] = useState<DownloadTask | null>(null);
  const [visibleColumns, setVisibleColumns] = useState<Record<ColumnKey, boolean>>(() => {
    try {
      const saved = localStorage.getItem("boltdm_columns");
      if (saved) return JSON.parse(saved);
    } catch {}
    return {
      name: true,
      size: true,
      progress: true,
      speed: true,
      status: true,
      eta: true,
      threads: false,
      engine: false,
      modified: true,
    };
  });

  useEffect(() => {
    try {
      localStorage.setItem("boltdm_columns", JSON.stringify(visibleColumns));
    } catch {}
  }, [visibleColumns]);
  const [bridgeOk, setBridgeOk] = useState(false);
  const [history, setHistory] = useState<History>({ total: [], byId: {} });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [diskSpace, setDiskSpace] = useState<{ total_bytes: number; free_bytes: number } | null>(
    null
  );

  const {
    events,
    toasts,
    unreadCount,
    pushNotification,
    dismissToast,
    markRead,
    markAllRead,
    clearLog,
  } = useNotifications();

  const omniRef = useRef<HTMLInputElement>(null);
  const tasksRef = useRef<DownloadTask[]>([]);
  tasksRef.current = tasks;
  const settingsRef = useRef<AppSettings | null>(null);
  settingsRef.current = settings;
  const prevStatusRef = useRef<Map<string, DownloadStatus>>(new Map());
  const localAddedIdsRef = useRef<Set<string>>(new Set());
  const prevBridgeRef = useRef<boolean | null>(null);
  const schedulerPausedIdsRef = useRef<Set<string>>(new Set());
  const schedulerWasInWindowRef = useRef<boolean | null>(null);
  const postActionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Initial load + live progress events
  useEffect(() => {
    api
      .listDownloads()
      .then((list) => {
        const map = new Map<string, DownloadStatus>();
        for (const t of list) map.set(t.id, t.status);
        prevStatusRef.current = map;
        setTasks(list);
      })
      .catch(console.error);
    api.getSettings().then(setSettings).catch(console.error);

    let unlisten: (() => void) | undefined;
    api.onProgress((updated) => {
      const prevStatus = prevStatusRef.current.get(updated.id);
      prevStatusRef.current.set(updated.id, updated.status);

      const s = settingsRef.current;
      const prefs = {
        os: s?.notify_os ?? true,
        sound: s?.notify_sound ?? true,
      };

      if (prevStatus === undefined) {
        const isLocal = localAddedIdsRef.current.has(updated.id);
        let host = "";
        try {
          host = new URL(updated.url).hostname;
        } catch {
          host = "";
        }
        const sizeLabel = updated.total_size ? formatSize(updated.total_size) : "Probing size";
        pushNotification(
          {
            category: "transfer",
            tone: "primary",
            badge: isLocal ? "Download Started" : "Chrome Extension • Added",
            title: updated.filename,
            meta: `${sizeLabel}${host ? ` • ${isLocal ? host : `Intercepted from ${host}`}` : ""} • ${updated.connections}T`,
            logMeta: `${host ? `${host} • ` : ""}${sizeLabel} • ${updated.connections}T`,
            taskId: updated.id,
            url: updated.url,
            actions: [
              { label: "View in Queue", type: "view_in_queue", variant: "primary" },
              { label: "Pause", type: "pause", variant: "secondary" },
            ],
            logAction: {
              type: "view_in_queue",
              icon: "open_in_new",
              label: "View in queue",
              tone: "primary",
            },
          },
          { showToast: true, prefs: { os: false, sound: false } }
        );
      } else if (prevStatus !== updated.status) {
        const filePath = `${updated.save_dir}\\${updated.filename}`;
        if (updated.status === "completed") {
          const sizeLabel = formatSize(updated.total_size ?? updated.downloaded);
          pushNotification(
            {
              category: "transfer",
              tone: "success",
              badge: "Transfer Complete",
              title: updated.filename,
              meta: `${sizeLabel} • ${updated.save_dir}`,
              logMeta: `${sizeLabel} • ${updated.save_dir}`,
              taskId: updated.id,
              filePath,
              url: updated.url,
              actions: [
                { label: "Open Folder", type: "open_folder", variant: "success" },
                { label: "Copy Link", type: "copy_link", variant: "secondary" },
              ],
              logAction: {
                type: "open_folder",
                icon: "folder_open",
                label: "Open folder",
                tone: "muted",
              },
            },
            { showToast: s?.notify_on_complete ?? true, prefs }
          );
        } else if (updated.status === "error") {
          const errText = updated.error ?? "Transfer failed";
          pushNotification(
            {
              category: "error",
              tone: "error",
              badge: "Transfer Failed",
              title: updated.filename,
              meta: `${errText} • ${updated.connections}T aborted`,
              logMeta: `${errText} • ${updated.connections}T aborted`,
              taskId: updated.id,
              url: updated.url,
              actions: [
                { label: "Retry", type: "retry", variant: "error" },
                { label: "Copy Link", type: "copy_link", variant: "secondary" },
              ],
              logAction: {
                type: "retry",
                icon: "refresh",
                label: "Retry download",
                tone: "primary",
              },
            },
            { showToast: s?.notify_on_error ?? true, prefs }
          );
        } else if (updated.status === "paused") {
          const progressLabel = updated.total_size
            ? `${formatSize(updated.downloaded)} / ${formatSize(updated.total_size)}`
            : formatSize(updated.downloaded);
          pushNotification(
            {
              category: "transfer",
              tone: "warning",
              badge: "Transfer Paused",
              title: updated.filename,
              meta: `${progressLabel} • Paused`,
              logMeta: `${progressLabel} • Paused`,
              taskId: updated.id,
              url: updated.url,
              actions: [
                { label: "Resume", type: "resume", variant: "warning" },
                { label: "View in Queue", type: "view_in_queue", variant: "secondary" },
              ],
              logAction: {
                type: "resume",
                icon: "play_arrow",
                label: "Resume download",
                tone: "primary",
              },
            },
            {
              showToast: s?.notify_on_paused ?? false,
              prefs: { os: false, sound: false },
            }
          );
        }
      }

      setTasks((prev) => {
        const idx = prev.findIndex((t) => t.id === updated.id);
        if (idx === -1) return [updated, ...prev];
        const copy = [...prev];
        copy[idx] = updated;
        return copy;
      });
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      if (unlisten) unlisten();
    };
  }, [pushNotification]);

  // 1 Hz throughput sampler (aggregate sparkline + per-transfer 60s graph)
  useEffect(() => {
    const timer = setInterval(() => {
      setHistory((prev) => {
        const cur = tasksRef.current;
        const total = cur
          .filter((t) => t.status === "downloading")
          .reduce((sum, t) => sum + t.speed_bps, 0);
        const byId: Record<string, number[]> = {};
        for (const t of cur) {
          const old = prev.byId[t.id];
          const v = t.status === "downloading" ? t.speed_bps : 0;
          if (!old && v === 0) continue;
          byId[t.id] = [...(old ?? []), v].slice(-60);
        }
        return { total: [...prev.total, total].slice(-30), byId };
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Browser-extension bridge health
  useEffect(() => {
    let stopped = false;
    const check = async () => {
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), 800);
      try {
        const res = await fetch(BRIDGE_HEALTH, { signal: ctrl.signal });
        if (!stopped) {
          const ok = res.ok;
          setBridgeOk(ok);
          if (prevBridgeRef.current !== null && prevBridgeRef.current !== ok) {
            pushNotification(
              {
                category: "system",
                tone: ok ? "primary" : "warning",
                badge: ok ? "Bridge Connected" : "Bridge Offline",
                title: ok
                  ? "Chrome native bridge reconnected"
                  : "Chrome native bridge disconnected",
                meta: ok
                  ? "127.0.0.1:17890 • Intercept active"
                  : "127.0.0.1:17890 • Extension unreachable",
                logStatusTag: ok ? "OK" : undefined,
                logAction: ok
                  ? undefined
                  : {
                      type: "open_settings",
                      icon: "settings",
                      label: "Open settings",
                      tone: "muted",
                    },
              },
              { showToast: !ok, prefs: { os: false, sound: false } }
            );
          }
          prevBridgeRef.current = ok;
        }
      } catch {
        if (!stopped) {
          setBridgeOk(false);
          if (prevBridgeRef.current === true) {
            pushNotification(
              {
                category: "system",
                tone: "warning",
                badge: "Bridge Offline",
                title: "Chrome native bridge disconnected",
                meta: "127.0.0.1:17890 • Extension unreachable",
                logAction: {
                  type: "open_settings",
                  icon: "settings",
                  label: "Open settings",
                  tone: "muted",
                },
              },
              { showToast: true, prefs: { os: false, sound: false } }
            );
          }
          prevBridgeRef.current = false;
        }
      } finally {
        clearTimeout(to);
      }
    };
    check();
    const timer = setInterval(check, 5000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, []);

  // Keyboard: Ctrl+N focus omnibar, Ctrl+, open settings
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey) return;
      if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        omniRef.current?.focus();
      } else if (e.key === ",") {
        e.preventDefault();
        setView("settings");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const counts: Counts = useMemo(() => {
    const categories: Record<CategoryKey, number> = {
      video: 0,
      archives: 0,
      software: 0,
      documents: 0,
      audio: 0,
    };
    for (const t of tasks) {
      const c = t.category as CategoryKey | undefined;
      if (c && c in categories) categories[c] += 1;
    }
    return {
      all: tasks.length,
      active: tasks.filter((t) => IS_ACTIVE.includes(t.status)).length,
      completed: tasks.filter((t) => t.status === "completed").length,
      failed: tasks.filter((t) => IS_FAILED.includes(t.status)).length,
      categories,
    };
  }, [tasks]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = tasks.filter((t) => {
      if (q && !t.filename.toLowerCase().includes(q) && !t.url.toLowerCase().includes(q)) {
        return false;
      }
      if (view === "active") return IS_ACTIVE.includes(t.status);
      if (view === "completed") return t.status === "completed";
      if (view === "failed") return IS_FAILED.includes(t.status);
      if (view.startsWith("cat:")) return t.category === view.slice(4);
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === "name") return a.filename.localeCompare(b.filename);
      if (sortBy === "size") return (b.total_size ?? 0) - (a.total_size ?? 0);
      if (sortBy === "status") return a.status.localeCompare(b.status);
      return b.created_at.localeCompare(a.created_at);
    });
  }, [tasks, view, search, sortBy]);

  const totalSpeed = useMemo(
    () =>
      tasks
        .filter((t) => t.status === "downloading")
        .reduce((sum, t) => sum + t.speed_bps, 0),
    [tasks]
  );

  const selectedTask =
    tasks.find((t) => t.id === selectedId) ?? filtered[0] ?? null;

  const handleAddOrEdit = async (req: AddDownloadRequest, editId?: string) => {
    if (editId) {
      const updated = await api.updateDownload(editId, req);
      setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      return;
    }
    const created = await api.addDownload(req);
    localAddedIdsRef.current.add(created.id);
    setTasks((prev) => [created, ...prev.filter((t) => t.id !== created.id)]);
    setSelectedId(created.id);
  };

  const openSettingsAt = (sectionId?: string) => {
    setView("settings");
    setSettingsScrollTarget(sectionId ?? null);
  };

  const handlePasteFromClipboard = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (/^https?:\/\//i.test(text)) {
        setOmni(text);
        setShowAdd(true);
      }
    } catch {}
  };

  const menuActions: TopBarMenuActions = {
    onAddNewUrl: () => {
      setEditTask(null);
      setShowAdd(true);
    },
    onBatchAddUrls: () => setShowBatchAdd(true),
    onPasteAndStart: handlePasteFromClipboard,
    onImportFromFile: async () => {
      const path = await api.pickFile([{ name: "URL List / Playlist", extensions: ["txt", "m3u8"] }]);
      if (!path) return;
      const urls = await api.importUrlsFromFile(path).catch(() => []);
      for (const u of urls) {
        await handleAddOrEdit({ url: u }).catch(console.error);
      }
    },
    onExportList: async () => {
      const path = await api.saveFile("bolt-dm-downloads.json", [
        { name: "JSON", extensions: ["json"] },
        { name: "Text URLs", extensions: ["txt"] },
      ]);
      if (path) await api.exportDownloadList(path).catch(console.error);
    },
    onExit: () => api.quitApp().catch(console.error),
    hasSelectedTask: !!selectedTask,
    selectedCompleted: selectedTask?.status === "completed",
    onOpenFile: () => {
      if (selectedTask) {
        api.openFile(`${selectedTask.save_dir}\\${selectedTask.filename}`).catch(console.error);
      }
    },
    onOpenFolder: () => {
      if (selectedTask) {
        api.revealFile(`${selectedTask.save_dir}\\${selectedTask.filename}`).catch(console.error);
      }
    },
    onCopyUrl: () => {
      if (selectedTask) navigator.clipboard.writeText(selectedTask.url).catch(console.error);
    },
    onRenameFile: () => {
      if (selectedTask) setRenameTask(selectedTask);
    },
    onMoveFile: async () => {
      if (!selectedTask) return;
      const dir = await api.pickFolder(selectedTask.save_dir);
      if (dir) {
        const updated = await api.moveDownloadFile(selectedTask.id, dir).catch(() => null);
        if (updated) setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      }
    },
    onVerifySha256: async () => {
      if (!selectedTask) return;
      try {
        const hash = await api.verifyFileSha256(`${selectedTask.save_dir}\\${selectedTask.filename}`);
        pushNotification(
          {
            category: "system",
            tone: "success",
            badge: "SHA-256 Verified",
            title: selectedTask.filename,
            meta: hash,
            logMeta: hash,
            actions: [],
          },
          { showToast: true, prefs: { os: false, sound: false } }
        );
      } catch (err) {
        pushNotification(
          {
            category: "error",
            tone: "error",
            badge: "Checksum Error",
            title: selectedTask.filename,
            meta: String(err),
            logMeta: String(err),
            actions: [],
          },
          { showToast: true, prefs: { os: false, sound: false } }
        );
      }
    },
    onRemoveFromList: () => {
      if (selectedTask) handleRemove(selectedTask.id);
    },
    onDeleteFromDisk: () => {
      if (!selectedTask) return;
      if (confirm(`Delete "${selectedTask.filename}" from disk permanently?`)) {
        api.deleteDownloadWithFile(selectedTask.id).catch(console.error);
        setTasks((prev) => prev.filter((t) => t.id !== selectedTask.id));
      }
    },
    onResumeSelected: () => {
      if (checkedIds.size > 0) {
        checkedIds.forEach((id) => api.resumeDownload(id).catch(console.error));
      } else if (selectedTask) {
        api.resumeDownload(selectedTask.id).catch(console.error);
      } else {
        resumeAll();
      }
    },
    onPauseSelected: () => {
      if (checkedIds.size > 0) {
        checkedIds.forEach((id) => api.pauseDownload(id).catch(console.error));
      } else if (selectedTask) {
        api.pauseDownload(selectedTask.id).catch(console.error);
      }
    },
    onStopAll: () => api.pauseAllDownloads().catch(console.error),
    onRedownloadSelected: () => {
      if (selectedTask) {
        setEditTask(selectedTask);
        setShowAdd(true);
      }
    },
    onClearCompleted: () => {
      tasks
        .filter((t) => t.status === "completed")
        .forEach((t) => handleRemove(t.id));
    },
    onClearFailed: () => {
      tasks
        .filter((t) => IS_FAILED.includes(t.status))
        .forEach((t) => handleRemove(t.id));
    },
    speedLimitKbps: settings?.speed_limit_enabled ? settings.speed_limit_kbps : 0,
    onSetSpeedLimit: async (kbps: number) => {
      if (!settings) return;
      const next: AppSettings = {
        ...settings,
        speed_limit_enabled: kbps > 0,
        speed_limit_kbps: kbps,
      };
      await handleSaveSettings(next);
    },
    onOpenSettings: openSettingsAt,
    sidebarVisible,
    onToggleSidebar: () => setSidebarVisible((v) => !v),
    inspectorOpen,
    onToggleInspector: () => setInspectorOpen((v) => !v),
    showDiskWidget,
    onToggleDiskWidget: () => setShowDiskWidget((v) => !v),
    visibleColumns,
    onToggleColumn: (col) =>
      setVisibleColumns((prev) => ({ ...prev, [col]: !prev[col] })),
    sortBy,
    onSetSortBy: setSortBy,
    rowDensity,
    onSetRowDensity: setRowDensity,
    onCheckHealth: () => setShowHealth(true),
    onOpenShortcuts: () => setShowShortcuts(true),
    onOpenDiagnosticsFolder: () => api.openDiagnosticsFolder().catch(console.error),
    onCheckUpdates: () => setShowHealth(true),
    onOpenAbout: () => setShowAbout(true),
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setShowBatchAdd(true);
      } else if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setEditTask(null);
        setShowAdd(true);
      } else if (e.ctrlKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setSidebarVisible((v) => !v);
      } else if (e.ctrlKey && e.key.toLowerCase() === "i") {
        e.preventDefault();
        setInspectorOpen((v) => !v);
      } else if (e.ctrlKey && e.key === ",") {
        e.preventDefault();
        openSettingsAt();
      } else if (e.ctrlKey && e.key.toLowerCase() === "o" && selectedTask) {
        e.preventDefault();
        api.revealFile(`${selectedTask.save_dir}\\${selectedTask.filename}`).catch(console.error);
      } else if (!inInput && e.key === "F2" && selectedTask) {
        e.preventDefault();
        setRenameTask(selectedTask);
      } else if (!inInput && e.key === "Delete" && selectedTask) {
        e.preventDefault();
        if (e.shiftKey) menuActions.onDeleteFromDisk();
        else handleRemove(selectedTask.id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedTask]);

  const handleNotificationAction = useCallback(
    (notification: AppNotification, action: NotificationActionType) => {
      switch (action) {
        case "view_in_queue":
          setView("all");
          if (notification.taskId) setSelectedId(notification.taskId);
          setDrawerOpen(false);
          api.focusMainWindow().catch(console.error);
          break;
        case "pause":
          if (notification.taskId) {
            api.pauseDownload(notification.taskId).catch(console.error);
          }
          break;
        case "resume":
        case "retry":
          if (notification.taskId) {
            api.resumeDownload(notification.taskId).catch(console.error);
          }
          break;
        case "open_folder":
          if (notification.filePath) {
            api.revealFile(notification.filePath).catch(console.error);
          }
          break;
        case "copy_link":
          if (notification.url) {
            navigator.clipboard.writeText(notification.url).catch(console.error);
          }
          break;
        case "open_settings":
          setView("settings");
          setDrawerOpen(false);
          api.focusMainWindow().catch(console.error);
          break;
        case "cancel_post_action":
          if (postActionTimerRef.current) {
            clearTimeout(postActionTimerRef.current);
            postActionTimerRef.current = null;
          }
          break;
      }
    },
    []
  );

  // Show exit-confirm modal when close_behavior is "ask" (Rust always cancels the raw close)
  useEffect(() => {
    let unlistenExit: (() => void) | undefined;
    let unlistenSettings: (() => void) | undefined;
    api.onExitConfirmRequested(() => setShowExitConfirm(true)).then((fn) => {
      unlistenExit = fn;
    });
    api.onOpenSettingsRequested(() => setView("settings")).then((fn) => {
      unlistenSettings = fn;
    });
    return () => {
      if (unlistenExit) unlistenExit();
      if (unlistenSettings) unlistenSettings();
    };
  }, []);

  // Sync active toast stack to the floating desktop overlay window
  useEffect(() => {
    api.emitToastSync(toasts).catch(console.error);
    if (toasts.length === 0) {
      api.syncToastWindow(false, 0).catch(console.error);
    }
  }, [toasts]);

  // Handle dismiss & action clicks coming back from the floating overlay window
  useEffect(() => {
    let unlistenDismiss: (() => void) | undefined;
    let unlistenAction: (() => void) | undefined;

    api.onToastDismiss((id) => dismissToast(id)).then((fn) => {
      unlistenDismiss = fn;
    });
    api
      .onToastAction(({ notification, action }) => {
        dismissToast(notification.id);
        handleNotificationAction(notification, action);
      })
      .then((fn) => {
        unlistenAction = fn;
      });

    return () => {
      if (unlistenDismiss) unlistenDismiss();
      if (unlistenAction) unlistenAction();
    };
  }, [dismissToast, handleNotificationAction]);

  const handleRemove = async (id: string) => {
    await api.removeDownload(id);
    setTasks((prev) => prev.filter((t) => t.id !== id));
  };

  const handleSaveSettings = async (next: AppSettings) => {
    const saved = await api.updateSettings(next);
    setSettings(saved);
  };

  const handleResetSettings = async () => {
    const defaults = await api.resetSettings();
    setSettings(defaults);
  };

  const submitOmnibar = async () => {
    const links = omni.split(/[\s,]+/).filter((u) => /^https?:\/\//i.test(u));
    if (links.length === 0) {
      if (omni.trim() === "") setShowAdd(true); // empty Fetch -> advanced dialog
      else setOmniErr(true);
      return;
    }
    setOmniErr(false);
    try {
      for (const link of links) await handleAdd({ url: link });
      setOmni("");
    } catch (e) {
      console.error(e);
      setOmniErr(true);
    }
  };

  const resumeAll = () => {
    tasks
      .filter((t) => t.status === "paused")
      .forEach((t) => api.resumeDownload(t.id).catch(console.error));
  };

  const limitLabel =
    settings && settings.speed_limit_kbps > 0
      ? `Limit: ${formatSize(settings.speed_limit_kbps * 1024)}/s`
      : "Limit: Unlimited";

  const driveMatch = settings?.default_save_dir.match(/^[A-Za-z]:/);
  const driveLabel = driveMatch ? `${driveMatch[0].toUpperCase()}\\` : "disk";

  // Poll real disk free/total space for the default save directory
  useEffect(() => {
    const dir = settings?.default_save_dir;
    if (!dir) return;
    let stopped = false;
    const refresh = () => {
      api
        .getDiskSpace(dir)
        .then((d) => {
          if (!stopped) setDiskSpace(d);
        })
        .catch(() => {
          if (!stopped) setDiskSpace(null);
        });
    };
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [settings?.default_save_dir]);

  return (
    <div className="h-screen flex flex-col bg-canvas text-on-canvas select-none">
      <TopBar
        appName={APP_NAME}
        search={search}
        onSearchChange={setSearch}
        unreadNotifications={unreadCount}
        notificationsOpen={drawerOpen}
        onToggleNotifications={() => setDrawerOpen((o) => !o)}
        actions={menuActions}
      />

      <div
        className="flex-1 grid min-h-0"
        style={{ gridTemplateColumns: sidebarVisible ? "256px 1fr" : "1fr" }}
      >
        {sidebarVisible && (
          <Sidebar
            view={view}
            onView={setView}
            counts={counts}
            driveLabel={driveLabel}
            diskSpace={diskSpace}
            showDiskWidget={showDiskWidget}
            onOpenStorageSettings={() => openSettingsAt("settings-temp-buffer")}
          />
        )}

        <main className="flex flex-col min-w-0 min-h-0 bg-canvas">
          {view !== "settings" && (
            <div className="px-5 py-3 border-b border-border/70 flex items-center justify-between gap-4 shrink-0">
              <form
                className="flex items-center flex-1 min-w-[240px] max-w-[320px]"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitOmnibar();
                }}
              >
                <label
                  className={`flex items-center h-11 w-full bg-surface border rounded-xl pl-3.5 pr-1.5 gap-2.5 focus-within:border-primary/80 transition-colors ${
                    omniErr ? "border-error" : "border-border"
                  }`}
                >
                  <Icon name="add_link" className="text-lg text-on-surface-muted shrink-0" />
                  <input
                    ref={omniRef}
                    type="text"
                    inputMode="url"
                    value={omni}
                    onChange={(e) => {
                      setOmni(e.target.value);
                      setOmniErr(false);
                    }}
                    placeholder="Add Url"
                    aria-label="Add Url"
                    className="w-full h-full bg-transparent border-none p-0 text-[13px] text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:ring-0"
                  />
                  <button
                    type="submit"
                    title="Add Download"
                    aria-label="Add Download"
                    className="w-8 h-8 rounded-full bg-gradient-to-br from-[#2DD4BF] via-[#6366F1] to-[#A855F7] text-white flex items-center justify-center shrink-0 hover:opacity-90 transition-opacity shadow-[0_2px_12px_rgba(139,92,246,0.4)]"
                  >
                    <Icon name="cloud_download" className="text-[16px]" />
                  </button>
                </label>
              </form>

              <nav aria-label="Download actions" className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    if (checkedIds.size > 0) {
                      checkedIds.forEach((id) => api.resumeDownload(id).catch(console.error));
                    } else {
                      resumeAll();
                    }
                  }}
                  className="flex flex-col items-center justify-center gap-1 px-3 py-1.5 rounded-xl text-on-surface-muted hover:text-on-surface hover:bg-surface-hover transition-colors"
                >
                  <Icon name="play_arrow" className="text-lg" />
                  <span className="font-label text-[11px]">Resume</span>
                </button>
                <button
                  type="button"
                  disabled={checkedIds.size === 0}
                  onClick={() => {
                    checkedIds.forEach((id) => api.pauseDownload(id).catch(console.error));
                  }}
                  className="flex flex-col items-center justify-center gap-1 px-3 py-1.5 rounded-xl text-on-surface-muted hover:text-on-surface hover:bg-surface-hover disabled:opacity-35 disabled:pointer-events-none transition-colors"
                >
                  <Icon name="stop" className="text-lg" />
                  <span className="font-label text-[11px]">Stop</span>
                </button>
                <button
                  type="button"
                  onClick={() => api.pauseAllDownloads().catch(console.error)}
                  className="flex flex-col items-center justify-center gap-1 px-3 py-1.5 rounded-xl text-on-surface-muted hover:text-on-surface hover:bg-surface-hover transition-colors"
                >
                  <Icon name="pause_circle" className="text-lg" />
                  <span className="font-label text-[11px]">Stop All</span>
                </button>

                <div className="h-7 w-px bg-border mx-1.5" aria-hidden="true" />

                <button
                  type="button"
                  disabled={checkedIds.size === 0}
                  onClick={() => {
                    checkedIds.forEach((id) => handleRemove(id));
                    setCheckedIds(new Set());
                  }}
                  className="flex flex-col items-center justify-center gap-1 px-3 py-1.5 rounded-xl text-on-surface-muted hover:text-error hover:bg-surface-hover disabled:opacity-35 disabled:pointer-events-none transition-colors"
                >
                  <Icon name="delete" className="text-lg" />
                  <span className="font-label text-[11px]">Delete</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedTask) {
                      setEditTask(selectedTask);
                      setShowAdd(true);
                    } else {
                      openSettingsAt();
                    }
                  }}
                  className="flex flex-col items-center justify-center gap-1 px-3 py-1.5 rounded-xl text-on-surface-muted hover:text-on-surface hover:bg-surface-hover transition-colors"
                >
                  <Icon name="settings" className="text-lg" />
                  <span className="font-label text-[11px]">Options</span>
                </button>
              </nav>
            </div>
          )}
          {view === "settings" ? (
            settings && (
              <SettingsPage
                settings={settings}
                bridgeOk={bridgeOk}
                scrollTarget={settingsScrollTarget}
                onSave={handleSaveSettings}
                onReset={handleResetSettings}
              />
            )
          ) : (
            <>
              <section aria-label="Download list" className="flex-1 overflow-y-auto min-h-0">
                <TransferTable
                  tasks={filtered}
                  selectedId={selectedTask?.id ?? null}
                  checkedIds={checkedIds}
                  onSelect={setSelectedId}
                  onToggleCheck={(id) =>
                    setCheckedIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(id)) next.delete(id);
                      else next.add(id);
                      return next;
                    })
                  }
                  onToggleAll={() =>
                    setCheckedIds((prev) =>
                      filtered.length > 0 && filtered.every((t) => prev.has(t.id))
                        ? new Set()
                        : new Set(filtered.map((t) => t.id))
                    )
                  }
                  onPause={(id) => api.pauseDownload(id).catch(console.error)}
                  onResume={(id) => api.resumeDownload(id).catch(console.error)}
                  onRemove={handleRemove}
                  onReveal={(t) =>
                    api.revealFile(`${t.save_dir}\\${t.filename}`).catch(console.error)
                  }
                  onCopy={(t) => navigator.clipboard.writeText(t.url).catch(console.error)}
                  onInspect={(t) => {
                    setSelectedId(t.id);
                    setInspectorOpen(true);
                  }}
                  totalSpeed={totalSpeed}
                  visibleColumns={visibleColumns}
                  rowDensity={rowDensity}
                />
              </section>
              <Inspector
                task={selectedTask}
                open={inspectorOpen}
                onToggle={() => setInspectorOpen((o) => !o)}
                history={selectedTask ? history.byId[selectedTask.id] ?? [] : []}
              />
            </>
          )}
        </main>
      </div>

      {showAdd && settings && (
        <AddDownloadModal
          defaultSaveDir={settings.default_save_dir}
          defaultConnections={settings.default_connections}
          initialUrl={editTask ? editTask.url : omni}
          editTask={editTask}
          onClose={() => {
            setShowAdd(false);
            setEditTask(null);
          }}
          onSubmit={handleAddOrEdit}
        />
      )}

      {showBatchAdd && (
        <BatchAddModal
          onClose={() => setShowBatchAdd(false)}
          onSubmit={async (urls) => {
            for (const u of urls) {
              await handleAddOrEdit({ url: u }).catch(console.error);
            }
          }}
        />
      )}

      {showHealth && <EngineHealthModal onClose={() => setShowHealth(false)} />}
      {showShortcuts && <ShortcutsModal onClose={() => setShowShortcuts(false)} />}
      {showAbout && <AboutModal onClose={() => setShowAbout(false)} />}
      {renameTask && (
        <RenameModal
          initialName={renameTask.filename}
          onClose={() => setRenameTask(null)}
          onConfirm={async (newName) => {
            const updated = await api
              .renameDownloadFile(renameTask.id, newName)
              .catch(() => null);
            if (updated) {
              setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
            }
          }}
        />
      )}

      {showExitConfirm && (
        <ExitConfirmModal
          activeCount={tasks.filter((t) => IS_ACTIVE.includes(t.status)).length}
          onRunInBackground={() => {
            setShowExitConfirm(false);
            api.hideMainWindow().catch(console.error);
          }}
          onQuitCompletely={() => {
            setShowExitConfirm(false);
            api.quitApp().catch(console.error);
          }}
        />
      )}

      <NotificationDrawer
        open={drawerOpen}
        events={events}
        unreadCount={unreadCount}
        onClose={() => setDrawerOpen(false)}
        onMarkRead={markRead}
        onMarkAllRead={markAllRead}
        onClear={clearLog}
        onAction={handleNotificationAction}
      />
    </div>
  );
};
