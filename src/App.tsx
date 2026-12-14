import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AddDownloadModal } from "./components/AddDownloadModal";
import { ExitConfirmModal } from "./components/ExitConfirmModal";
import { Inspector } from "./components/Inspector";
import { NotificationDrawer } from "./components/NotificationDrawer";
import { SettingsPage } from "./components/SettingsPage";
import { Sidebar, type CategoryKey, type Counts, type View } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { TransferTable } from "./components/TransferTable";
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
const IS_QUEUED = ["queued", "paused"];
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
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [omni, setOmni] = useState("");
  const [omniErr, setOmniErr] = useState(false);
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

          if (s?.nightly_schedule_enabled && s?.nightly_post_action !== "none") {
            const stillActive = tasksRef.current.some(
              (t) => t.id !== updated.id && IS_ACTIVE.includes(t.status)
            );
            if (!stillActive) {
              const action = s?.nightly_post_action ?? "notify";
              if (action === "notify") {
                pushNotification(
                  {
                    category: "system",
                    tone: "success",
                    badge: "Nightly Queue Finished",
                    title: "All scheduled transfers complete",
                    meta: "Nightly Schedule",
                    logMeta: "Nightly Schedule",
                    actions: [],
                  },
                  { showToast: true, prefs: { os: s?.notify_os ?? true, sound: false } }
                );
              } else {
                const label = action === "shutdown" ? "Shutting down" : "Sleeping";
                pushNotification(
                  {
                    category: "system",
                    tone: "warning",
                    badge: "Nightly Queue Finished",
                    title: `${label} in 30s`,
                    meta: "Nightly Schedule \u2022 Click Cancel to stop",
                    logMeta: "Nightly Schedule",
                    actions: [{ label: "Cancel", type: "cancel_post_action", variant: "secondary" }],
                  },
                  { showToast: true, prefs: { os: s?.notify_os ?? true, sound: false } }
                );
                postActionTimerRef.current = setTimeout(() => {
                  api.executePostAction(action).catch(console.error);
                }, 30_000);
              }
            }
          }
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
      queued: tasks.filter((t) => IS_QUEUED.includes(t.status)).length,
      completed: tasks.filter((t) => t.status === "completed").length,
      failed: tasks.filter((t) => IS_FAILED.includes(t.status)).length,
      categories,
    };
  }, [tasks]);

  const filtered = useMemo(() => {
    return tasks.filter((t) => {
      if (view === "active") return IS_ACTIVE.includes(t.status);
      if (view === "queued") return IS_QUEUED.includes(t.status);
      if (view === "completed") return t.status === "completed";
      if (view === "failed") return IS_FAILED.includes(t.status);
      if (view.startsWith("cat:")) return t.category === view.slice(4);
      return true;
    });
  }, [tasks, view]);

  const totalSpeed = useMemo(
    () =>
      tasks
        .filter((t) => t.status === "downloading")
        .reduce((sum, t) => sum + t.speed_bps, 0),
    [tasks]
  );

  const selectedTask =
    tasks.find((t) => t.id === selectedId) ?? filtered[0] ?? null;

  const handleAdd = async (req: AddDownloadRequest) => {
    const created = await api.addDownload(req);
    localAddedIdsRef.current.add(created.id);
    setTasks((prev) => [created, ...prev.filter((t) => t.id !== created.id)]);
    setSelectedId(created.id);
  };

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
    let unlisten: (() => void) | undefined;
    api.onExitConfirmRequested(() => setShowExitConfirm(true)).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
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

  // Nightly Schedule: pause/resume the queue at the configured window edges
  useEffect(() => {
    if (!settings?.nightly_schedule_enabled) {
      schedulerWasInWindowRef.current = null;
      return;
    }
    const start = settings.nightly_start;
    const end = settings.nightly_end;

    const check = () => {
      const inWindow = isWithinWindow(start, end, new Date());
      const was = schedulerWasInWindowRef.current;
      schedulerWasInWindowRef.current = inWindow;

      if (was === null) return; // first tick: just record state, don't act

      if (!inWindow && was) {
        const ids = tasksRef.current
          .filter((t) => IS_ACTIVE.includes(t.status) || t.status === "queued")
          .map((t) => t.id);
        ids.forEach((id) => api.pauseDownload(id).catch(console.error));
        schedulerPausedIdsRef.current = new Set(ids);
      } else if (inWindow && !was) {
        schedulerPausedIdsRef.current.forEach((id) => api.resumeDownload(id).catch(console.error));
        schedulerPausedIdsRef.current.clear();
      }
    };

    check();
    const timer = setInterval(check, 30_000);
    return () => clearInterval(timer);
  }, [settings?.nightly_schedule_enabled, settings?.nightly_start, settings?.nightly_end]);

  return (
    <div className="h-screen flex flex-col bg-canvas text-on-canvas select-none">
      <TopBar
        appName={APP_NAME}
        url={omni}
        urlError={omniErr}
        onUrlChange={(v) => {
          setOmni(v);
          setOmniErr(false);
        }}
        onSubmit={submitOmnibar}
        inputRef={omniRef}
        limitLabel={limitLabel}
        onOpenSettings={() => setView("settings")}
        totalSpeed={totalSpeed}
        speedHistory={history.total}
        bridgeOk={bridgeOk}
        onResumeAll={resumeAll}
        onPauseAll={() => api.pauseAllDownloads().catch(console.error)}
        unreadNotifications={unreadCount}
        notificationsOpen={drawerOpen}
        onToggleNotifications={() => setDrawerOpen((o) => !o)}
      />

      <div className="flex-1 grid min-h-0" style={{ gridTemplateColumns: "220px 1fr" }}>
        <Sidebar
          view={view}
          onView={setView}
          counts={counts}
          driveLabel={driveLabel}
          diskSpace={diskSpace}
          nightlyScheduleEnabled={settings?.nightly_schedule_enabled ?? false}
          nightlyStart={settings?.nightly_start ?? "02:00"}
        />

        <main className="flex flex-col min-w-0 min-h-0 bg-canvas">
          {view === "settings" ? (
            settings && (
              <SettingsPage
                settings={settings}
                bridgeOk={bridgeOk}
                onSave={handleSaveSettings}
                onReset={handleResetSettings}
              />
            )
          ) : (
            <>
              <section aria-label="Download queue" className="flex-1 overflow-y-auto min-h-0">
                <TransferTable
                  tasks={filtered}
                  selectedId={selectedTask?.id ?? null}
                  onSelect={setSelectedId}
                  onPause={(id) => api.pauseDownload(id).catch(console.error)}
                  onResume={(id) => api.resumeDownload(id).catch(console.error)}
                  onRemove={handleRemove}
                  onReveal={(t) =>
                    api.revealFile(`${t.save_dir}\\${t.filename}`).catch(console.error)
                  }
                  onCopy={(t) => navigator.clipboard.writeText(t.url).catch(console.error)}
                  onAdd={() => setShowAdd(true)}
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
          settings={settings}
          onClose={() => setShowAdd(false)}
          onSubmit={handleAdd}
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
