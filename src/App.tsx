import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Download,
  Layers,
  PauseCircle,
  Plus,
  Settings,
  Zap,
} from "lucide-react";
import { AddDownloadModal } from "./components/AddDownloadModal";
import { DownloadRow } from "./components/DownloadRow";
import { SettingsPage } from "./components/SettingsPage";
import { api } from "./services/tauriApi";
import type { AddDownloadRequest, AppSettings, DownloadTask } from "./types/download";
import { formatSpeed } from "./utils/format";

type View = "all" | "active" | "completed" | "paused" | "settings";

export const App: React.FC = () => {
  const [tasks, setTasks] = useState<DownloadTask[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [view, setView] = useState<View>("all");
  const [showAdd, setShowAdd] = useState(false);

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

  const filtered = useMemo(() => {
    return tasks.filter((t) => {
      if (view === "active") {
        return ["queued", "probing", "downloading", "merging"].includes(t.status);
      }
      if (view === "completed") return t.status === "completed";
      if (view === "paused") return t.status === "paused" || t.status === "error";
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

  const handleAdd = async (req: AddDownloadRequest) => {
    const created = await api.addDownload(req);
    setTasks((prev) => [created, ...prev.filter((t) => t.id !== created.id)]);
  };

  const handleRemove = async (id: string) => {
    await api.removeDownload(id);
    setTasks((prev) => prev.filter((t) => t.id !== id));
  };

  const handleSaveSettings = async (next: AppSettings) => {
    const saved = await api.updateSettings(next);
    setSettings(saved);
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <Zap size={20} className="brand-icon" />
          <span>Bolt DM</span>
        </div>

        <nav className="nav">
          <button
            className={`nav-item ${view === "all" ? "active" : ""}`}
            onClick={() => setView("all")}
          >
            <Layers size={16} /> All Downloads
            <span className="count">{tasks.length}</span>
          </button>
          <button
            className={`nav-item ${view === "active" ? "active" : ""}`}
            onClick={() => setView("active")}
          >
            <Download size={16} /> Downloading
          </button>
          <button
            className={`nav-item ${view === "paused" ? "active" : ""}`}
            onClick={() => setView("paused")}
          >
            <PauseCircle size={16} /> Paused / Error
          </button>
          <button
            className={`nav-item ${view === "completed" ? "active" : ""}`}
            onClick={() => setView("completed")}
          >
            <CheckCircle2 size={16} /> Completed
          </button>
        </nav>

        <div className="sidebar-footer">
          <button
            className={`nav-item ${view === "settings" ? "active" : ""}`}
            onClick={() => setView("settings")}
          >
            <Settings size={16} /> Settings
          </button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="topbar-left">
            <h1>
              {view === "all"
                ? "All Downloads"
                : view === "active"
                ? "Downloading"
                : view === "paused"
                ? "Paused & Errors"
                : view === "completed"
                ? "Completed"
                : "Settings"}
            </h1>
            {totalSpeed > 0 && (
              <span className="total-speed">Total: {formatSpeed(totalSpeed)}</span>
            )}
          </div>
          {view !== "settings" && (
            <button className="btn-primary" onClick={() => setShowAdd(true)}>
              <Plus size={16} /> Add URL
            </button>
          )}
        </header>

        <section className="list-area">
          {view === "settings" ? (
            settings && <SettingsPage settings={settings} onSave={handleSaveSettings} />
          ) : filtered.length === 0 ? (
            <div className="empty-state">
              <Download size={36} />
              <p>No downloads here yet.</p>
              <button className="btn-primary" onClick={() => setShowAdd(true)}>
                <Plus size={15} /> Add your first download
              </button>
            </div>
          ) : (
            filtered.map((task) => (
              <DownloadRow
                key={task.id}
                task={task}
                onPause={(id) => api.pauseDownload(id)}
                onResume={(id) => api.resumeDownload(id)}
                onCancel={(id) => api.cancelDownload(id)}
                onRemove={handleRemove}
              />
            ))
          )}
        </section>
      </main>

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
