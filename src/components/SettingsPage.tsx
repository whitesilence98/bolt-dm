import React, { useState } from "react";
import { Check, FolderOpen, RotateCcw } from "lucide-react";
import { api } from "../services/tauriApi";
import type { AppSettings, CloseBehavior } from "../types/download";

interface Props {
  settings: AppSettings;
  onSave: (next: AppSettings) => Promise<void>;
}

const DEFAULT_UA = "BoltDM/0.1 (Multi-Part Downloader)";

export const SettingsPage: React.FC<Props> = ({ settings, onSave }) => {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  const update = <K extends keyof AppSettings>(key: K, val: AppSettings[K]) => {
    setDraft((prev) => ({ ...prev, [key]: val }));
    setSavedToast(false);
  };

  const handleBrowse = async () => {
    const picked = await api.pickFolder(draft.default_save_dir);
    if (picked) update("default_save_dir", picked);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        ...draft,
        default_save_dir: draft.default_save_dir.trim(),
        user_agent: draft.user_agent.trim() || DEFAULT_UA,
      });
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2200);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="settings-page" onSubmit={handleSave}>
      {/* General & Startup */}
      <section className="settings-card">
        <h3>General & Startup</h3>

        <label className="toggle-row">
          <div>
            <div className="setting-title">Launch Bolt DM on Windows startup</div>
            <div className="setting-desc">
              Automatically start in the background when you sign in to Windows.
            </div>
          </div>
          <input
            type="checkbox"
            checked={draft.launch_on_startup}
            onChange={(e) => update("launch_on_startup", e.target.checked)}
          />
        </label>

        <label className="toggle-row">
          <div>
            <div className="setting-title">Start minimized to system tray</div>
            <div className="setting-desc">
              Keep the main window hidden on launch; open it anytime from the tray icon.
            </div>
          </div>
          <input
            type="checkbox"
            checked={draft.start_minimized}
            onChange={(e) => update("start_minimized", e.target.checked)}
          />
        </label>

        <label className="toggle-row">
          <div>
            <div className="setting-title">Auto-resume unfinished downloads</div>
            <div className="setting-desc">
              Automatically continue paused downloads when Bolt DM starts.
            </div>
          </div>
          <input
            type="checkbox"
            checked={draft.auto_resume_on_start}
            onChange={(e) => update("auto_resume_on_start", e.target.checked)}
          />
        </label>

        <div className="field">
          <span className="setting-title">When clicking the Close (X) button</span>
          <div className="segmented">
            {(
              [
                { value: "minimize_to_tray", label: "Minimize to Tray (run in background)" },
                { value: "exit", label: "Exit App Completely" },
              ] as { value: CloseBehavior; label: string }[]
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`seg-btn ${draft.close_behavior === opt.value ? "active" : ""}`}
                onClick={() => update("close_behavior", opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Downloads & Performance */}
      <section className="settings-card">
        <h3>Downloads & Performance</h3>

        <label className="field">
          <span className="setting-title">Default Download Folder</span>
          <div className="input-row">
            <input
              type="text"
              value={draft.default_save_dir}
              onChange={(e) => update("default_save_dir", e.target.value)}
            />
            <button type="button" className="btn-secondary" onClick={handleBrowse}>
              <FolderOpen size={15} /> Browse
            </button>
          </div>
        </label>

        <div className="grid-2">
          <label className="field">
            <span className="setting-title">
              Default Connections ({draft.default_connections})
            </span>
            <input
              type="range"
              min={1}
              max={32}
              value={draft.default_connections}
              onChange={(e) => update("default_connections", Number(e.target.value))}
            />
            <span className="setting-desc">Sweet spot: 8–16 parallel streams per file.</span>
          </label>

          <label className="field">
            <span className="setting-title">
              Max Concurrent Downloads ({draft.max_concurrent_downloads})
            </span>
            <input
              type="range"
              min={1}
              max={10}
              value={draft.max_concurrent_downloads}
              onChange={(e) =>
                update("max_concurrent_downloads", Number(e.target.value))
              }
            />
            <span className="setting-desc">Extra downloads stay queued until a slot opens.</span>
          </label>
        </div>

        <label className="field">
          <span className="setting-title">Global Speed Limit (KB/s, 0 = Unlimited)</span>
          <input
            type="number"
            min={0}
            step={256}
            value={draft.speed_limit_kbps}
            onChange={(e) =>
              update("speed_limit_kbps", Math.max(0, Number(e.target.value) || 0))
            }
          />
          <span className="setting-desc">
            {draft.speed_limit_kbps === 0
              ? "Unlimited — full bandwidth."
              : `Capped at ${(draft.speed_limit_kbps / 1024).toFixed(2)} MB/s per active download.`}
          </span>
        </label>
      </section>

      {/* Network */}
      <section className="settings-card">
        <h3>Network</h3>
        <label className="field">
          <span className="setting-title">User-Agent</span>
          <div className="input-row">
            <input
              type="text"
              value={draft.user_agent}
              onChange={(e) => update("user_agent", e.target.value)}
            />
            <button
              type="button"
              className="btn-secondary"
              onClick={() => update("user_agent", DEFAULT_UA)}
              title="Reset to default"
            >
              <RotateCcw size={15} /> Reset
            </button>
          </div>
        </label>
      </section>

      <div className="settings-actions">
        {savedToast && (
          <span className="saved-pill">
            <Check size={14} /> Settings saved
          </span>
        )}
        <button type="submit" className="btn-primary" disabled={saving}>
          {saving ? "Saving..." : "Save Settings"}
        </button>
      </div>
    </form>
  );
};
