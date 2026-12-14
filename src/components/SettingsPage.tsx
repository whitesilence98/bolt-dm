import React, { useEffect, useState } from "react";
import { Icon } from "./Icon";
import { api } from "../services/tauriApi";
import type { AppSettings, CloseBehavior } from "../types/download";

interface Props {
  settings: AppSettings;
  bridgeOk: boolean;
  onSave: (next: AppSettings) => Promise<void>;
  onReset: () => Promise<void>;
}

const THREAD_OPTIONS = [4, 8, 16, 32] as const;

const EXTENSION_GROUPS: { label: string; exts: string[] }[] = [
  { label: "Archives", exts: ["zip", "rar", "7z", "tar", "gz", "tar.gz", "tar.xz"] },
  { label: "Disk / Installers", exts: ["iso", "dmg", "exe", "msi", "pkg", "deb", "rpm"] },
  { label: "Video", exts: ["mp4", "mkv", "avi", "mov", "webm", "flv"] },
  { label: "Audio", exts: ["mp3", "wav", "flac", "aac", "ogg"] },
  { label: "Documents", exts: ["pdf", "docx", "xlsx", "pptx"] },
];

const Toggle: React.FC<{
  checked: boolean;
  label: string;
  onChange: (next: boolean) => void;
}> = ({ checked, label, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`w-10 h-5 border flex items-center p-0.5 shrink-0 transition-colors duration-state-change ease-state-change ${
      checked
        ? "bg-primary-container border-primary justify-end"
        : "bg-canvas border-border justify-start"
    }`}
  >
    <span className={`w-3.5 h-3.5 block ${checked ? "bg-primary" : "bg-on-surface-muted"}`} />
  </button>
);

export const SettingsPage: React.FC<Props> = ({ settings, bridgeOk, onSave, onReset }) => {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const isDirty = JSON.stringify(draft) !== JSON.stringify(settings);

  const allExts = draft.intercept_extensions.split(",").map((s) => s.trim()).filter(Boolean);
  const knownExts = new Set(EXTENSION_GROUPS.flatMap((g) => g.exts));
  const checkedExts = new Set(allExts.filter((e) => knownExts.has(e)));
  const otherExts = allExts.filter((e) => !knownExts.has(e)).join(", ");
  const toggleExt = (ext: string) => {
    const next = new Set(checkedExts);
    if (next.has(ext)) next.delete(ext);
    else next.add(ext);
    const others = otherExts.split(",").map((s) => s.trim()).filter(Boolean);
    update("intercept_extensions", [...next, ...others].join(", "));
  };
  const setOtherExts = (val: string) => {
    const others = val.split(",").map((s) => s.trim()).filter(Boolean);
    update("intercept_extensions", [...checkedExts, ...others].join(", "));
  };

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const update = <K extends keyof AppSettings>(key: K, val: AppSettings[K]) => {
    setDraft((prev) => ({ ...prev, [key]: val }));
    setSavedToast(false);
  };

  const handleBrowseSaveDir = async () => {
    const picked = await api.pickFolder(draft.default_save_dir);
    if (picked) update("default_save_dir", picked);
  };

  const handleDiscard = () => {
    setDraft(settings);
    setSavedToast(false);
    setSaveError(null);
  };

  const handleApply = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await onSave({
        ...draft,
        default_save_dir: draft.default_save_dir.trim(),
      });
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2500);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0">
      {/* Settings Top Sub-header */}
      <div className="h-12 px-6 bg-surface border-b border-border flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3">
          <h1 className="font-title text-title-lg text-on-surface">
            Preferences &amp; Engine Configuration
          </h1>
          <span className="font-mono text-mono-sm text-on-surface-subtle border border-border px-2 py-0.5">
            v0.1.0-x64
          </span>
        </div>
        <div className="flex items-center gap-2">
          {saveError && (
            <span className="font-mono text-mono-sm text-error">Save failed: {saveError}</span>
          )}
          {!saveError && savedToast && (
            <span className="font-mono text-mono-sm text-success">Configuration saved</span>
          )}
          <button
            type="button"
            disabled={!isDirty || saving}
            onClick={handleDiscard}
            className="inline-flex items-center justify-center h-8 px-3 bg-canvas text-on-surface-muted border border-border hover:bg-surface-hover hover:text-on-surface disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-state-change ease-state-change"
          >
            <span className="font-label text-label-md">Discard Changes</span>
          </button>
          <button
            type="button"
            disabled={!isDirty || saving}
            onClick={handleApply}
            className="inline-flex items-center justify-center h-8 px-3 bg-primary text-on-primary border border-primary hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-1 focus-visible:outline-primary transition-colors duration-state-change ease-state-change"
          >
            <span className="font-label text-label-md">
              {saving ? "Applying..." : "Apply Configuration"}
            </span>
          </button>
        </div>
      </div>

      {/* Scrollable Settings Grid */}
      <div className="flex-1 overflow-y-auto p-6 min-h-0">
        <div className="max-w-5xl mx-auto grid grid-cols-12 gap-6">
          {/* Section 0: General & Startup */}
          <section className="col-span-12 bg-surface border border-border flex flex-col">
            <header className="px-4 py-3 border-b border-border flex items-center justify-between bg-canvas">
              <div className="flex items-center gap-2">
                <Icon name="power_settings_new" className="text-sm text-primary" />
                <h2 className="font-title text-title-md text-on-surface">General &amp; Startup</h2>
              </div>
              <span className="font-mono text-mono-sm text-on-surface-subtle">
                System Tray • Daemon
              </span>
            </header>

            <div className="grid grid-cols-2 divide-x divide-border">
              <div className="divide-y divide-border">
                <div className="p-4 flex items-center justify-between gap-4">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-label text-label-md text-on-surface">
                      Launch at System Startup
                    </span>
                    <span className="font-body text-body-sm text-on-surface-muted">
                      Start Bolt DM background daemon minimized to tray
                    </span>
                  </div>
                  <Toggle
                    checked={draft.launch_on_startup}
                    label="Launch at System Startup"
                    onChange={(v) => update("launch_on_startup", v)}
                  />
                </div>

                {/* TODO(unwired): Clipboard URL Monitoring */}
                <div className="p-4 flex items-center justify-between gap-4">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-label text-label-md text-on-surface">
                      Clipboard URL Monitoring
                    </span>
                    <span className="font-body text-body-sm text-on-surface-muted">
                      Prompt or auto-queue when valid download URLs are copied
                    </span>
                  </div>
                  <Toggle
                    checked={draft.clipboard_monitor}
                    label="Clipboard URL Monitoring"
                    onChange={(v) => update("clipboard_monitor", v)}
                  />
                </div>
              </div>

              <div className="divide-y divide-border">
                <div className="p-4 flex items-center justify-between gap-4">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-label text-label-md text-on-surface">
                      On Window Close
                    </span>
                    <span className="font-body text-body-sm text-on-surface-muted">
                      Behavior when clicking the main window close button
                    </span>
                  </div>
                  <select
                    aria-label="On window close behavior"
                    value={draft.close_behavior}
                    onChange={(e) => update("close_behavior", e.target.value as CloseBehavior)}
                    className="h-8 px-2 bg-canvas text-on-surface font-label text-label-md border border-border focus:outline-none focus:border-primary focus:ring-0"
                  >
                    <option value="minimize_to_tray">Minimize to Tray</option>
                    <option value="ask">Ask Every Time</option>
                    <option value="exit">Exit Bolt DM</option>
                  </select>
                </div>

                <div className="p-4 flex items-center justify-between gap-4">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-label text-label-md text-on-surface">
                      Completion Notifications
                    </span>
                    <span className="font-body text-body-sm text-on-surface-muted">
                      Show toast and log entry when transfers complete
                    </span>
                  </div>
                  <Toggle
                    checked={draft.notify_on_complete}
                    label="Completion Notifications"
                    onChange={(v) => update("notify_on_complete", v)}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Section 0b: Notifications & Alerts */}
          <section className="col-span-12 bg-surface border border-border flex flex-col">
            <header className="px-4 py-3 border-b border-border flex items-center justify-between bg-canvas">
              <div className="flex items-center gap-2">
                <Icon name="notifications" className="text-sm text-primary" />
                <h2 className="font-title text-title-md text-on-surface">
                  Notifications &amp; Alerts
                </h2>
              </div>
              <span className="font-mono text-mono-sm text-on-surface-subtle">
                Toast • OS • Audio
              </span>
            </header>

            <div className="grid grid-cols-2 divide-x divide-border">
              <div className="divide-y divide-border">
                <div className="p-4 flex items-center justify-between gap-4">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-label text-label-md text-on-surface">
                      OS Desktop Notifications
                    </span>
                    <span className="font-body text-body-sm text-on-surface-muted">
                      Dispatch native OS alerts when window is unfocused
                    </span>
                  </div>
                  <Toggle
                    checked={draft.notify_os}
                    label="OS Desktop Notifications"
                    onChange={(v) => update("notify_os", v)}
                  />
                </div>

                <div className="p-4 flex items-center justify-between gap-4">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-label text-label-md text-on-surface">
                      Notification Sound
                    </span>
                    <span className="font-body text-body-sm text-on-surface-muted">
                      Play synthesized chime on completion or failure
                    </span>
                  </div>
                  <Toggle
                    checked={draft.notify_sound}
                    label="Notification Sound"
                    onChange={(v) => update("notify_sound", v)}
                  />
                </div>
              </div>

              <div className="divide-y divide-border">
                <div className="p-4 flex items-center justify-between gap-4">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-label text-label-md text-on-surface">
                      Failure Alerts
                    </span>
                    <span className="font-body text-body-sm text-on-surface-muted">
                      Notify immediately when a transfer encounters an error
                    </span>
                  </div>
                  <Toggle
                    checked={draft.notify_on_error}
                    label="Failure Alerts"
                    onChange={(v) => update("notify_on_error", v)}
                  />
                </div>

                <div className="p-4 flex items-center justify-between gap-4">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-label text-label-md text-on-surface">
                      Paused Transfer Alerts
                    </span>
                    <span className="font-body text-body-sm text-on-surface-muted">
                      Show toast when a download is paused
                    </span>
                  </div>
                  <Toggle
                    checked={draft.notify_on_paused}
                    label="Paused Transfer Alerts"
                    onChange={(v) => update("notify_on_paused", v)}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Section 1: Connection & Multi-Threading */}
          <section className="col-span-6 bg-surface border border-border flex flex-col">
            <header className="px-4 py-3 border-b border-border flex items-center justify-between bg-canvas">
              <div className="flex items-center gap-2">
                <Icon name="hub" className="text-sm text-primary" />
                <h2 className="font-title text-title-md text-on-surface">
                  Connection &amp; Multi-Threading
                </h2>
              </div>
              <span className="font-mono text-mono-sm text-on-surface-subtle">HTTP/2 • TCP</span>
            </header>

            <div className="divide-y divide-border">
              {/* Max Threads per Download */}
              <div className="p-4 flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="font-label text-label-md text-on-surface">
                    Max Threads per Download
                  </span>
                  <span className="font-body text-body-sm text-on-surface-muted">
                    Parallel byte-range streams opened per file
                  </span>
                </div>
                <div
                  className="inline-flex border border-border bg-canvas shrink-0"
                  role="group"
                  aria-label="Max threads per download"
                >
                  {THREAD_OPTIONS.map((n, idx) => {
                    const active = draft.default_connections === n;
                    return (
                      <button
                        key={n}
                        type="button"
                        onClick={() => update("default_connections", n)}
                        className={`h-7 px-2.5 font-mono text-mono-sm transition-colors duration-state-change ease-state-change ${
                          idx < THREAD_OPTIONS.length - 1 ? "border-r border-border" : ""
                        } ${
                          active
                            ? "bg-primary-container text-primary"
                            : "text-on-surface-muted hover:bg-surface-hover"
                        }`}
                      >
                        {n}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Concurrent Active Transfers */}
              <div className="p-4 flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="font-label text-label-md text-on-surface">
                    Concurrent Active Transfers
                  </span>
                  <span className="font-body text-body-sm text-on-surface-muted">
                    Maximum simultaneous files in Main Queue
                  </span>
                </div>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={draft.max_concurrent_downloads}
                  onChange={(e) =>
                    update(
                      "max_concurrent_downloads",
                      Math.min(10, Math.max(1, Number(e.target.value) || 1))
                    )
                  }
                  aria-label="Concurrent active transfers"
                  className="w-20 h-8 px-2 bg-canvas text-on-surface font-mono text-mono-md text-right border border-border focus:outline-none focus:border-primary focus:ring-0 tabular-nums"
                />
              </div>

              {/* TODO(unwired): Minimum Chunk Size */}
              <div className="p-4 flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="font-label text-label-md text-on-surface">
                    Minimum Chunk Size
                  </span>
                  <span className="font-body text-body-sm text-on-surface-muted">
                    Threshold before splitting into parallel segments
                  </span>
                </div>
                <select
                  aria-label="Minimum chunk size"
                  value={draft.min_chunk_size_mb}
                  onChange={(e) => update("min_chunk_size_mb", Number(e.target.value))}
                  className="h-8 px-2 bg-canvas text-on-surface font-mono text-mono-md border border-border focus:outline-none focus:border-primary focus:ring-0"
                >
                  <option value={2}>2 MB</option>
                  <option value={4}>4 MB</option>
                  <option value={8}>8 MB</option>
                  <option value={16}>16 MB</option>
                </select>
              </div>

              {/* TODO(unwired): Dynamic Segment Work-Stealing */}
              <div className="p-4 flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="font-label text-label-md text-on-surface">
                    Dynamic Segment Work-Stealing
                  </span>
                  <span className="font-body text-body-sm text-on-surface-muted">
                    Reassign finished threads to slower byte ranges
                  </span>
                </div>
                <Toggle
                  checked={draft.work_stealing}
                  label="Dynamic Segment Work-Stealing"
                  onChange={(v) => update("work_stealing", v)}
                />
              </div>
            </div>
          </section>

          {/* Section 2: Storage & Verification */}
          <section className="col-span-6 bg-surface border border-border flex flex-col">
            <header className="px-4 py-3 border-b border-border flex items-center justify-between bg-canvas">
              <div className="flex items-center gap-2">
                <Icon name="hard_drive" className="text-sm text-primary" />
                <h2 className="font-title text-title-md text-on-surface">
                  Storage &amp; Verification
                </h2>
              </div>
              <span className="font-mono text-mono-sm text-on-surface-subtle tabular-nums">
                -- GB Free
              </span>
            </header>

            <div className="divide-y divide-border">
              {/* Default Save Directory */}
              <div className="p-4 flex flex-col gap-2">
                <label
                  className="font-label text-label-md text-on-surface"
                  htmlFor="input-save-dir"
                >
                  Default Save Directory
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="input-save-dir"
                    type="text"
                    value={draft.default_save_dir}
                    onChange={(e) => update("default_save_dir", e.target.value)}
                    className="flex-1 h-8 px-3 bg-canvas text-on-surface font-mono text-mono-md border border-border focus:outline-none focus:border-primary focus:ring-0"
                  />
                  <button
                    type="button"
                    onClick={handleBrowseSaveDir}
                    className="h-8 px-3 bg-canvas text-on-surface border border-border hover:bg-surface-hover font-label text-label-md shrink-0"
                  >
                    Browse
                  </button>
                </div>
              </div>

              {/* Auto-Categorize Subfolders */}
              <div className="p-4 flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="font-label text-label-md text-on-surface">
                    Auto-Categorize Subfolders
                  </span>
                  <span className="font-body text-body-sm text-on-surface-muted">
                    Route Video, Archives, Software, Documents, and Audio into subfolders
                  </span>
                </div>
                <Toggle
                  checked={draft.auto_categorize}
                  label="Auto-Categorize Subfolders"
                  onChange={(v) => update("auto_categorize", v)}
                />
              </div>

              {/* TODO(unwired): Auto-Verify SHA-256 Checksum */}
              <div className="p-4 flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="font-label text-label-md text-on-surface">
                    Auto-Verify SHA-256 Checksum
                  </span>
                  <span className="font-body text-body-sm text-on-surface-muted">
                    Compute digest on completion when header hash exists
                  </span>
                </div>
                <Toggle
                  checked={draft.auto_verify_sha256}
                  label="Auto-Verify SHA-256 Checksum"
                  onChange={(v) => update("auto_verify_sha256", v)}
                />
              </div>
            </div>
          </section>

          {/* Section 3: Browser Extension */}
          <section className="col-span-6 bg-surface border border-border flex flex-col">
            <header className="px-4 py-3 border-b border-border flex items-center justify-between bg-canvas">
              <div className="flex items-center gap-2">
                <Icon
                  name="extension"
                  className={`text-sm ${bridgeOk ? "text-success" : "text-error"}`}
                />
                <h2 className="font-title text-title-md text-on-surface">Browser Extension</h2>
              </div>
              <span
                role="status"
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 border ${
                  bridgeOk
                    ? "bg-success-container border-success text-on-success-container"
                    : "bg-error-container border-error text-on-error-container"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 ${bridgeOk ? "bg-success" : "bg-error"}`}
                  aria-hidden="true"
                />
                <span className="font-label text-label-sm uppercase">
                  {bridgeOk ? "Bridge Active" : "Bridge Offline"}
                </span>
              </span>
            </header>

            <div className="p-4 flex flex-col gap-3 border-b border-border">
              <p className="font-body text-body-sm text-on-surface-muted">
                Not yet published to the Chrome or Edge store. Load it manually as an
                unpacked extension to let your browser hand downloads off to Bolt DM.
              </p>
              <ol className="font-body text-body-sm text-on-surface-muted list-decimal list-inside flex flex-col gap-1">
                <li>Open the extension folder below</li>
                <li>
                  Go to <code className="font-mono text-mono-sm">chrome://extensions</code> (or{" "}
                  <code className="font-mono text-mono-sm">edge://extensions</code>)
                </li>
                <li>Enable "Developer mode"</li>
                <li>Click "Load unpacked" and select the opened folder</li>
              </ol>
              <button
                type="button"
                onClick={() => api.openExtensionFolder().catch(console.error)}
                className="self-start h-8 px-3 flex items-center gap-1.5 bg-canvas border border-border text-on-surface font-label text-label-sm hover:bg-surface-variant"
              >
                <Icon name="folder_open" className="text-sm" />
                Open Extension Folder
              </button>
            </div>

            <div className="divide-y divide-border">
              {/* TODO(unwired): Intercept File Extensions */}
              <div className="p-4 flex flex-col gap-3">
                <span className="font-label text-label-md text-on-surface">
                  Intercept File Extensions
                </span>
                <div className="grid grid-cols-2 gap-3">
                  {EXTENSION_GROUPS.map((group) => (
                    <div key={group.label} className="flex flex-col gap-1">
                      <span className="font-label text-label-sm text-on-surface-muted">
                        {group.label}
                      </span>
                      <div className="flex flex-wrap gap-x-3 gap-y-1">
                        {group.exts.map((ext) => (
                          <label
                            key={ext}
                            className="flex items-center gap-1.5 font-mono text-mono-sm text-on-surface"
                          >
                            <input
                              type="checkbox"
                              checked={checkedExts.has(ext)}
                              onChange={() => toggleExt(ext)}
                              className="accent-primary"
                            />
                            {ext}
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex flex-col gap-1">
                  <label
                    className="font-label text-label-sm text-on-surface-muted"
                    htmlFor="input-extensions-other"
                  >
                    Other (comma-separated)
                  </label>
                  <input
                    id="input-extensions-other"
                    type="text"
                    value={otherExts}
                    onChange={(e) => setOtherExts(e.target.value)}
                    className="w-full h-8 px-3 bg-canvas text-on-surface font-mono text-mono-md border border-border focus:outline-none focus:border-primary focus:ring-0"
                  />
                </div>
                <span className="font-body text-body-sm text-on-surface-muted">
                  Captured from Chrome, Edge, and Firefox
                </span>
              </div>

              {/* TODO(unwired): Minimum Capture Size */}
              <div className="p-4 flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="font-label text-label-md text-on-surface">
                    Minimum Capture Size
                  </span>
                  <span className="font-body text-body-sm text-on-surface-muted">
                    Ignore small browser assets below threshold
                  </span>
                </div>
                <select
                  aria-label="Minimum capture size"
                  value={draft.min_capture_size_kb}
                  onChange={(e) => update("min_capture_size_kb", Number(e.target.value))}
                  className="h-8 px-2 bg-canvas text-on-surface font-mono text-mono-md border border-border focus:outline-none focus:border-primary focus:ring-0"
                >
                  <option value={512}>512 KB</option>
                  <option value={1024}>1.0 MB</option>
                  <option value={2048}>2.0 MB</option>
                  <option value={10240}>10.0 MB</option>
                </select>
              </div>
            </div>
          </section>

          {/* Section 4: Scheduler & Automation */}
          <section className="col-span-6 bg-surface border border-border flex flex-col">
            <header className="px-4 py-3 border-b border-border flex items-center justify-between bg-canvas">
              <div className="flex items-center gap-2">
                <Icon name="nights_stay" className="text-sm text-warning" />
                <h2 className="font-title text-title-md text-on-surface">
                  Scheduler &amp; Automation
                </h2>
              </div>
              <span className="font-mono text-mono-sm text-on-surface-subtle tabular-nums">
                {draft.nightly_schedule_enabled ? `${draft.nightly_start} – ${draft.nightly_end}` : "Off"}
              </span>
            </header>

            <div className="divide-y divide-border">
              <div className="p-4 flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="font-label text-label-md text-on-surface">
                    Enable Nightly Schedule
                  </span>
                  <span className="font-body text-body-sm text-on-surface-muted">
                    Pause transfers outside the window below, resume automatically inside it
                  </span>
                </div>
                <Toggle
                  checked={draft.nightly_schedule_enabled}
                  label="Enable Nightly Schedule"
                  onChange={(v) => update("nightly_schedule_enabled", v)}
                />
              </div>

              <div className="p-4 flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="font-label text-label-md text-on-surface">
                    Nightly Queue Window
                  </span>
                  <span className="font-body text-body-sm text-on-surface-muted">
                    Start scheduled batch transfers automatically
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="text"
                    value={draft.nightly_start}
                    onChange={(e) => update("nightly_start", e.target.value)}
                    aria-label="Schedule start time"
                    className="w-16 h-8 px-2 bg-canvas text-on-surface font-mono text-mono-md text-center border border-border focus:outline-none focus:border-primary focus:ring-0 tabular-nums"
                  />
                  <span className="font-mono text-mono-sm text-on-surface-muted">to</span>
                  <input
                    type="text"
                    value={draft.nightly_end}
                    onChange={(e) => update("nightly_end", e.target.value)}
                    aria-label="Schedule end time"
                    className="w-16 h-8 px-2 bg-canvas text-on-surface font-mono text-mono-md text-center border border-border focus:outline-none focus:border-primary focus:ring-0 tabular-nums"
                  />
                </div>
              </div>

              <div className="p-4 flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="font-label text-label-md text-on-surface">
                    On Queue Completion
                  </span>
                  <span className="font-body text-body-sm text-on-surface-muted">
                    Action to take once the nightly schedule's transfers finish
                  </span>
                </div>
                <select
                  aria-label="On queue completion action"
                  value={draft.nightly_post_action}
                  onChange={(e) =>
                    update("nightly_post_action", e.target.value as typeof draft.nightly_post_action)
                  }
                  className="h-8 px-2 bg-canvas text-on-surface font-label text-label-md border border-border focus:outline-none focus:border-primary focus:ring-0"
                >
                  <option value="none">None</option>
                  <option value="notify">Notify Only</option>
                  <option value="sleep">Sleep PC</option>
                  <option value="shutdown">Shut Down PC</option>
                </select>
              </div>
            </div>
          </section>

          {/* Section 5: Reset & Maintenance */}
          <section className="col-span-12 bg-surface border border-border p-4 flex items-center justify-between gap-4">
            <div className="flex flex-col gap-0.5">
              <span className="font-label text-label-md text-error">
                Reset &amp; Maintenance
              </span>
              <span className="font-body text-body-sm text-on-surface-muted">
                Restore factory engine defaults without deleting downloaded files.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (confirm("Reset all settings to defaults?")) onReset();
                }}
                className="h-8 px-3 bg-error-container text-on-error-container border border-error hover:opacity-90 font-label text-label-md transition-opacity duration-state-change ease-state-change"
              >
                Reset Defaults
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
