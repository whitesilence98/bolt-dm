import React, { useEffect, useMemo, useRef, useState } from "react";
import { AddDownloadModal } from "./components/AddDownloadModal";
import { Inspector } from "./components/Inspector";
import { SettingsPage } from "./components/SettingsPage";
import { Sidebar, type Counts, type View } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { TransferTable } from "./components/TransferTable";
import { api } from "./services/tauriApi";
import type { AddDownloadRequest, AppSettings, DownloadTask } from "./types/download";
import { formatSize } from "./utils/format";

const APP_NAME = "Bolt DM";
const BRIDGE_HEALTH = "http://127.0.0.1:17890/health";

const IS_ACTIVE = ["downloading", "probing", "merging"];
const IS_QUEUED = ["queued", "paused"];
const IS_FAILED = ["error", "cancelled"];

interface History {
  total: number[];
  byId: Record<string, number[]>;
}

export const App: React.FC = () => {
  const [tasks, setTasks] = useState<DownloadTask[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [view, setView] = useState<View>("all");
  const [showAdd, setShowAdd] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [omni, setOmni] = useState("");
  const [omniErr, setOmniErr] = useState(false);
  const [bridgeOk, setBridgeOk] = useState(false);
  const [history, setHistory] = useState<History>({ total: [], byId: {} });

  const omniRef = useRef<HTMLInputElement>(null);
  const tasksRef = useRef<DownloadTask[]>([]);
  tasksRef.current = tasks;

  // Initial load + live progress events
  useEffect(() => {
    api.listDownloads().then(setTasks).catch(console.error);
    api.getSettings().then(setSettings).catch(console.error);

    let unlisten: (() => void) | undefined;
    api.onProgress((updated) => {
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
  }, []);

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
        if (!stopped) setBridgeOk(res.ok);
      } catch {
        if (!stopped) setBridgeOk(false);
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

  const counts: Counts = useMemo(
    () => ({
      all: tasks.length,
      active: tasks.filter((t) => IS_ACTIVE.includes(t.status)).length,
      queued: tasks.filter((t) => IS_QUEUED.includes(t.status)).length,
      completed: tasks.filter((t) => t.status === "completed").length,
      failed: tasks.filter((t) => IS_FAILED.includes(t.status)).length,
    }),
    [tasks]
  );

  const filtered = useMemo(() => {
    return tasks.filter((t) => {
      if (view === "active") return IS_ACTIVE.includes(t.status);
      if (view === "queued") return IS_QUEUED.includes(t.status);
      if (view === "completed") return t.status === "completed";
      if (view === "failed") return IS_FAILED.includes(t.status);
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
    setTasks((prev) => [created, ...prev.filter((t) => t.id !== created.id)]);
    setSelectedId(created.id);
  };

  const handleRemove = async (id: string) => {
    await api.removeDownload(id);
    setTasks((prev) => prev.filter((t) => t.id !== id));
  };

  const handleSaveSettings = async (next: AppSettings) => {
    const saved = await api.updateSettings(next);
    setSettings(saved);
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
      />

      <div className="flex-1 grid min-h-0" style={{ gridTemplateColumns: "220px 1fr" }}>
        <Sidebar view={view} onView={setView} counts={counts} driveLabel={driveLabel} />

        <main className="flex flex-col min-w-0 min-h-0 bg-canvas">
          {view === "settings" ? (
            settings && (
              <SettingsPage
                settings={settings}
                bridgeOk={bridgeOk}
                onSave={handleSaveSettings}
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
    </div>
  );
};
