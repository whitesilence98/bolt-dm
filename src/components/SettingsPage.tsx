import React, { useEffect, useState } from "react";
import { Icon } from "./Icon";
import { api } from "../services/tauriApi";
import type { AppSettings, CloseBehavior, EngineHealthResult } from "../types/download";

interface Props {
  settings: AppSettings;
  bridgeOk: boolean;
  scrollTarget?: string | null;
  onSave: (next: AppSettings) => Promise<void>;
  onReset: () => Promise<void>;
}

const THREAD_OPTIONS = [4, 8, 16, 32] as const;

const EXTENSION_GROUPS: { label: string; exts: string[] }[] = [
  { label: "Archives", exts: ["zip", "rar", "7z", "tar", "gz", "tar.gz", "tar.xz"] },
  { label: "Disk / Installers", exts: ["iso", "dmg", "exe", "msi", "pkg", "deb", "rpm"] },
  { label: "Video", exts: ["mp4", "mkv", "avi", "mov", "webm", "flv"] },
  { label: "Streaming Manifests", exts: ["m3u8", "mpd", "ts"] },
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

export const SettingsPage: React.FC<Props> = ({
  settings,
  bridgeOk,
  scrollTarget,
  onSave,
  onReset,
}) => {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [freeGb, setFreeGb] = useState<string | null>(null);
  const [health, setHealth] = useState<EngineHealthResult | null>(null);
  const [ytdlpMsg, setYtdlpMsg] = useState<string | null>(null);
  const [updatingYtdlp, setUpdatingYtdlp] = useState(false);
  const [newIgnoredDomain, setNewIgnoredDomain] = useState("");
  const [newOverrideDomain, setNewOverrideDomain] = useState("");
  const [newOverrideThreads, setNewOverrideThreads] = useState("8");
  const [newOverrideForceYtdlp, setNewOverrideForceYtdlp] = useState(false);

  useEffect(() => {
    if (!draft.default_save_dir) return;
    api
      .getDiskSpace(draft.default_save_dir)
      .then((d) => setFreeGb((d.free_bytes / 1024 ** 3).toFixed(1)))
      .catch(() => setFreeGb(null));
  }, [draft.default_save_dir]);

  useEffect(() => {
    api.checkEngineHealth().then(setHealth).catch(() => {});
  }, []);

  useEffect(() => {
    if (!scrollTarget) return;
    const el = document.getElementById(scrollTarget);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [scrollTarget]);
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
          <section id="settings-storage" className="col-span-6 bg-surface border border-border rounded-2xl overflow-hidden flex flex-col">
            <header className="px-4 py-3 border-b border-border flex items-center justify-between bg-canvas">
              <div className="flex items-center gap-2">
                <Icon name="hard_drive" className="text-sm text-primary" />
                <h2 className="font-title text-title-md text-on-surface">
                  Storage &amp; Verification
                </h2>
              </div>
              <span className="font-mono text-mono-sm text-accent tabular-nums">
                {freeGb ? `${freeGb} GB Free` : "-- GB Free"}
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
          <section id="settings-extension" className="col-span-6 bg-surface border border-border rounded-2xl overflow-hidden flex flex-col">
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

          {/* Section 4a: Bandwidth & Speed Limiter */}
          <section id="settings-bandwidth" className="col-span-6 bg-surface border border-border rounded-2xl overflow-hidden flex flex-col">
            <header className="px-4 py-3 border-b border-border flex items-center justify-between bg-canvas">
              <div className="flex items-center gap-2">
                <Icon name="speed" className="text-sm text-accent" />
                <h2 className="font-title text-title-md text-on-surface">
                  Bandwidth &amp; Speed Limiter
                </h2>
              </div>
              <span className="font-mono text-mono-sm text-on-surface-subtle tabular-nums">
                {draft.speed_limit_enabled && draft.speed_limit_kbps > 0
                  ? `${(draft.speed_limit_kbps / 1024).toFixed(1)} MB/s`
                  : "Unlimited"}
              </span>
            </header>
            <div className="divide-y divide-border">
              <div className="p-4 flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="font-label text-label-md text-on-surface">Global Speed Limit</span>
                  <span className="font-body text-body-sm text-on-surface-muted">
                    Cap total throughput across all active transfers (MB/s)
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    disabled={!draft.speed_limit_enabled}
                    value={Number(((draft.speed_limit_kbps || 0) / 1024).toFixed(1))}
                    onChange={(e) =>
                      update("speed_limit_kbps", Math.max(0, Math.round(Number(e.target.value) * 1024)))
                    }
                    className="w-20 h-8 px-2 rounded-lg bg-canvas text-on-surface font-mono text-mono-md border border-border disabled:opacity-40"
                  />
                  <Toggle
                    checked={draft.speed_limit_enabled}
                    label="Global Speed Limit"
                    onChange={(v) => update("speed_limit_enabled", v)}
                  />
                </div>
              </div>
              <div className="p-4 flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="font-label text-label-md text-on-surface">Scheduled Speed Limit</span>
                  <span className="font-body text-body-sm text-on-surface-muted">
                    Apply alternate cap (MB/s) during peak hours
                  </span>
                </div>
                <Toggle
                  checked={draft.scheduled_speed_limit_enabled}
                  label="Scheduled Speed Limit"
                  onChange={(v) => update("scheduled_speed_limit_enabled", v)}
                />
              </div>
              {draft.scheduled_speed_limit_enabled && (
                <div className="p-4 flex items-center justify-between gap-3 bg-canvas/40">
                  <div className="flex items-center gap-2">
                    <input
                      type="time"
                      value={draft.scheduled_speed_start}
                      onChange={(e) => update("scheduled_speed_start", e.target.value)}
                      className="h-8 px-2 rounded-lg bg-canvas border border-border font-mono text-mono-sm text-on-surface"
                    />
                    <span className="text-on-surface-muted text-xs">to</span>
                    <input
                      type="time"
                      value={draft.scheduled_speed_end}
                      onChange={(e) => update("scheduled_speed_end", e.target.value)}
                      className="h-8 px-2 rounded-lg bg-canvas border border-border font-mono text-mono-sm text-on-surface"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      value={Number(((draft.scheduled_speed_limit_kbps || 0) / 1024).toFixed(1))}
                      onChange={(e) =>
                        update(
                          "scheduled_speed_limit_kbps",
                          Math.max(0, Math.round(Number(e.target.value) * 1024))
                        )
                      }
                      className="w-20 h-8 px-2 rounded-lg bg-canvas border border-border font-mono text-mono-sm text-on-surface"
                    />
                    <span className="font-mono text-mono-sm text-on-surface-muted">MB/s</span>
                  </div>
                </div>
              )}
              <div className="p-4 grid grid-cols-3 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-muted">Max Retries</span>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={draft.max_retries_per_segment}
                    onChange={(e) => update("max_retries_per_segment", Number(e.target.value))}
                    className="h-8 px-2 rounded-lg bg-canvas border border-border font-mono text-mono-md text-on-surface"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-muted">Base Delay (s)</span>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={draft.base_retry_delay_secs}
                    onChange={(e) => update("base_retry_delay_secs", Number(e.target.value))}
                    className="h-8 px-2 rounded-lg bg-canvas border border-border font-mono text-mono-md text-on-surface"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-muted">Timeout (s)</span>
                  <input
                    type="number"
                    min={5}
                    max={120}
                    value={draft.connect_timeout_secs}
                    onChange={(e) => update("connect_timeout_secs", Number(e.target.value))}
                    className="h-8 px-2 rounded-lg bg-canvas border border-border font-mono text-mono-md text-on-surface"
                  />
                </label>
              </div>
            </div>
          </section>

          {/* Section 4b: Proxy & TLS Transport */}
          <section id="settings-proxy" className="col-span-6 bg-surface border border-border rounded-2xl overflow-hidden flex flex-col">
            <header className="px-4 py-3 border-b border-border flex items-center justify-between bg-canvas">
              <div className="flex items-center gap-2">
                <Icon name="vpn_lock" className="text-sm text-primary" />
                <h2 className="font-title text-title-md text-on-surface">
                  Proxy &amp; TLS Transport
                </h2>
              </div>
              <span className="font-mono text-mono-sm text-on-surface-subtle capitalize">
                {draft.proxy_mode}
              </span>
            </header>
            <div className="divide-y divide-border">
              <div className="p-4 flex items-center justify-between gap-4">
                <span className="font-label text-label-md text-on-surface">Proxy Mode</span>
                <select
                  value={draft.proxy_mode}
                  onChange={(e) => update("proxy_mode", e.target.value as AppSettings["proxy_mode"])}
                  className="h-8 px-2.5 rounded-lg bg-canvas border border-border text-on-surface text-label-md"
                >
                  <option value="system">System Proxy</option>
                  <option value="direct">Direct (No Proxy)</option>
                  <option value="custom">Custom HTTP / SOCKS5</option>
                </select>
              </div>
              {draft.proxy_mode === "custom" && (
                <div className="p-4 grid grid-cols-2 gap-2.5 bg-canvas/40">
                  <input
                    type="text"
                    value={draft.proxy_host}
                    onChange={(e) => update("proxy_host", e.target.value)}
                    placeholder="Host (e.g. 127.0.0.1)"
                    className="h-8 px-2.5 rounded-lg bg-canvas border border-border font-mono text-mono-sm text-on-surface"
                  />
                  <input
                    type="number"
                    value={draft.proxy_port}
                    onChange={(e) => update("proxy_port", Number(e.target.value))}
                    placeholder="Port (8080)"
                    className="h-8 px-2.5 rounded-lg bg-canvas border border-border font-mono text-mono-sm text-on-surface"
                  />
                  <input
                    type="text"
                    value={draft.proxy_username}
                    onChange={(e) => update("proxy_username", e.target.value)}
                    placeholder="Username (optional)"
                    className="h-8 px-2.5 rounded-lg bg-canvas border border-border font-mono text-mono-sm text-on-surface"
                  />
                  <input
                    type="password"
                    value={draft.proxy_password}
                    onChange={(e) => update("proxy_password", e.target.value)}
                    placeholder="Password (optional)"
                    className="h-8 px-2.5 rounded-lg bg-canvas border border-border font-mono text-mono-sm text-on-surface"
                  />
                </div>
              )}
              <div className="p-4 flex items-center justify-between gap-4">
                <span className="font-label text-label-md text-on-surface">HTTP Transport Profile</span>
                <select
                  value={draft.http_transport_profile}
                  onChange={(e) =>
                    update(
                      "http_transport_profile",
                      e.target.value as AppSettings["http_transport_profile"]
                    )
                  }
                  className="h-8 px-2.5 rounded-lg bg-canvas border border-border text-on-surface text-label-md"
                >
                  <option value="reqwest">Standard Rust (reqwest)</option>
                  <option value="browser">Browser Impersonation</option>
                </select>
              </div>
              <div className="p-4 flex items-center justify-between gap-4">
                <span className="font-label text-label-md text-on-surface">Max Redirect Hops</span>
                <input
                  type="number"
                  min={0}
                  max={25}
                  value={draft.max_redirect_hops}
                  onChange={(e) => update("max_redirect_hops", Number(e.target.value))}
                  className="w-20 h-8 px-2 rounded-lg bg-canvas border border-border font-mono text-mono-md text-on-surface"
                />
              </div>
            </div>
          </section>

          {/* Section 4c: Temporary Segment Buffer & Disk Guard */}
          <section id="settings-temp-buffer" className="col-span-6 bg-surface border border-border rounded-2xl overflow-hidden flex flex-col">
            <header className="px-4 py-3 border-b border-border flex items-center justify-between bg-canvas">
              <div className="flex items-center gap-2">
                <Icon name="sd_storage" className="text-sm text-accent" />
                <h2 className="font-title text-title-md text-on-surface">
                  Temporary Buffer &amp; Disk Guard
                </h2>
              </div>
            </header>
            <div className="divide-y divide-border">
              <div className="p-4 flex flex-col gap-2">
                <span className="font-label text-label-md text-on-surface">
                  Temporary Buffer Directory (.part / .seg)
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={draft.temp_buffer_dir}
                    onChange={(e) => update("temp_buffer_dir", e.target.value)}
                    placeholder="Same as destination folder"
                    className="flex-1 h-8 px-2.5 rounded-lg bg-canvas border border-border font-mono text-mono-sm text-on-surface"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const dir = await api.pickFolder(draft.temp_buffer_dir || draft.default_save_dir);
                      if (dir) update("temp_buffer_dir", dir);
                    }}
                    className="h-8 px-3 rounded-lg bg-surface-active border border-border text-label-sm text-on-surface hover:border-primary"
                  >
                    Browse
                  </button>
                </div>
              </div>
              <div className="p-4 flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="font-label text-label-md text-on-surface">Low-Disk Auto-Pause</span>
                  <span className="font-body text-body-sm text-on-surface-muted">
                    Pause active transfers if free space drops below threshold (GB)
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={500}
                    disabled={!draft.low_disk_auto_pause}
                    value={draft.low_disk_threshold_gb}
                    onChange={(e) => update("low_disk_threshold_gb", Number(e.target.value))}
                    className="w-16 h-8 px-2 rounded-lg bg-canvas border border-border font-mono text-mono-md text-on-surface disabled:opacity-40"
                  />
                  <Toggle
                    checked={draft.low_disk_auto_pause}
                    label="Low-Disk Auto-Pause"
                    onChange={(v) => update("low_disk_auto_pause", v)}
                  />
                </div>
              </div>
              <div className="p-4 flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="font-label text-label-md text-on-surface">Pre-Allocate Disk Space</span>
                  <span className="font-body text-body-sm text-on-surface-muted">
                    Reserve final file size before segment writes to reduce fragmentation
                  </span>
                </div>
                <Toggle
                  checked={draft.preallocate_disk_space}
                  label="Pre-Allocate Disk Space"
                  onChange={(v) => update("preallocate_disk_space", v)}
                />
              </div>
            </div>
          </section>

          {/* Section 4d: Media & Stream Engine */}
          <section id="settings-media" className="col-span-6 bg-surface border border-border rounded-2xl overflow-hidden flex flex-col">
            <header className="px-4 py-3 border-b border-border flex items-center justify-between bg-canvas">
              <div className="flex items-center gap-2">
                <Icon name="movie" className="text-sm text-primary" />
                <h2 className="font-title text-title-md text-on-surface">
                  Media &amp; Stream Engine
                </h2>
              </div>
              <button
                type="button"
                disabled={updatingYtdlp}
                onClick={async () => {
                  setUpdatingYtdlp(true);
                  setYtdlpMsg(null);
                  try {
                    const msg = await api.updateYtdlp();
                    setYtdlpMsg(msg);
                    api.checkEngineHealth().then(setHealth).catch(() => {});
                  } catch (err) {
                    setYtdlpMsg(String(err));
                  } finally {
                    setUpdatingYtdlp(false);
                  }
                }}
                className="px-2.5 py-1 rounded-lg bg-primary-container border border-primary/50 text-[11px] font-medium text-on-primary-container hover:opacity-90 disabled:opacity-40"
              >
                {updatingYtdlp ? "Updating…" : "Update yt-dlp"}
              </button>
            </header>
            <div className="divide-y divide-border">
              <div className="p-4 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-md text-on-surface">yt-dlp Path</span>
                  <span className="font-mono text-[11px] text-accent">
                    {health?.ytdlp_version ?? "Not detected"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={draft.ytdlp_path}
                    onChange={(e) => update("ytdlp_path", e.target.value)}
                    placeholder="Auto (yt-dlp in PATH)"
                    className="flex-1 h-8 px-2.5 rounded-lg bg-canvas border border-border font-mono text-mono-sm text-on-surface"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const f = await api.pickFile([{ name: "Executable", extensions: ["exe"] }]);
                      if (f) update("ytdlp_path", f);
                    }}
                    className="h-8 px-3 rounded-lg bg-surface-active border border-border text-label-sm text-on-surface"
                  >
                    Browse
                  </button>
                </div>
                {ytdlpMsg && <p className="font-mono text-[11px] text-on-surface-muted">{ytdlpMsg}</p>}
              </div>
              <div className="p-4 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-md text-on-surface">FFmpeg Path</span>
                  <span className="font-mono text-[11px] text-accent truncate max-w-[180px]">
                    {health?.ffmpeg_version ? "Detected" : "Not detected"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={draft.ffmpeg_path}
                    onChange={(e) => update("ffmpeg_path", e.target.value)}
                    placeholder="Auto (ffmpeg in PATH)"
                    className="flex-1 h-8 px-2.5 rounded-lg bg-canvas border border-border font-mono text-mono-sm text-on-surface"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const f = await api.pickFile([{ name: "Executable", extensions: ["exe"] }]);
                      if (f) update("ffmpeg_path", f);
                    }}
                    className="h-8 px-3 rounded-lg bg-surface-active border border-border text-label-sm text-on-surface"
                  >
                    Browse
                  </button>
                </div>
              </div>
              <div className="p-4 flex items-center justify-between gap-4">
                <span className="font-label text-label-md text-on-surface">HLS/DASH Fragment Workers</span>
                <input
                  type="number"
                  min={1}
                  max={32}
                  value={draft.hls_fragment_workers}
                  onChange={(e) => update("hls_fragment_workers", Number(e.target.value))}
                  className="w-20 h-8 px-2 rounded-lg bg-canvas border border-border font-mono text-mono-md text-on-surface"
                />
              </div>
              <div className="p-4 flex items-center justify-between gap-4">
                <span className="font-label text-label-md text-on-surface">Auto-Mux Audio + Video</span>
                <Toggle
                  checked={draft.auto_mux_av}
                  label="Auto-Mux Audio + Video"
                  onChange={(v) => update("auto_mux_av", v)}
                />
              </div>
              <div className="p-4 flex items-center justify-between gap-4">
                <span className="font-label text-label-md text-on-surface">
                  ServiceWorker In-Page Bridge
                </span>
                <Toggle
                  checked={draft.sw_in_page_bridge}
                  label="ServiceWorker In-Page Bridge"
                  onChange={(v) => update("sw_in_page_bridge", v)}
                />
              </div>
            </div>
          </section>

          {/* Section 4e: Site Rules & Domain Exclusions */}
          <section id="settings-site-rules" className="col-span-6 bg-surface border border-border rounded-2xl overflow-hidden flex flex-col">
            <header className="px-4 py-3 border-b border-border flex items-center justify-between bg-canvas">
              <div className="flex items-center gap-2">
                <Icon name="public_off" className="text-sm text-warning" />
                <h2 className="font-title text-title-md text-on-surface">
                  Site Rules &amp; Domain Exclusions
                </h2>
              </div>
            </header>
            <div className="divide-y divide-border p-4 flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <span className="font-label text-label-md text-on-surface">Ignored Domains</span>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newIgnoredDomain}
                    onChange={(e) => setNewIgnoredDomain(e.target.value)}
                    placeholder="e.g. localhost or internal.corp"
                    className="flex-1 h-8 px-2.5 rounded-lg bg-canvas border border-border font-mono text-mono-sm text-on-surface"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const d = newIgnoredDomain.trim().toLowerCase();
                      if (!d || draft.ignored_domains.includes(d)) return;
                      update("ignored_domains", [...draft.ignored_domains, d]);
                      setNewIgnoredDomain("");
                    }}
                    className="h-8 px-3 rounded-lg bg-surface-active border border-border text-label-sm text-on-surface"
                  >
                    Add
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(draft.ignored_domains ?? []).map((d) => (
                    <span
                      key={d}
                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-canvas border border-border font-mono text-[11px] text-on-surface-muted"
                    >
                      {d}
                      <button
                        type="button"
                        onClick={() =>
                          update(
                            "ignored_domains",
                            draft.ignored_domains.filter((x) => x !== d)
                          )
                        }
                        className="hover:text-error"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              <div className="pt-3 flex flex-col gap-2">
                <span className="font-label text-label-md text-on-surface">Per-Domain Overrides</span>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newOverrideDomain}
                    onChange={(e) => setNewOverrideDomain(e.target.value)}
                    placeholder="domain.com"
                    className="flex-1 h-8 px-2.5 rounded-lg bg-canvas border border-border font-mono text-mono-sm text-on-surface"
                  />
                  <input
                    type="number"
                    min={1}
                    max={32}
                    value={newOverrideThreads}
                    onChange={(e) => setNewOverrideThreads(e.target.value)}
                    title="Max threads"
                    className="w-14 h-8 px-2 rounded-lg bg-canvas border border-border font-mono text-mono-sm text-on-surface"
                  />
                  <label className="inline-flex items-center gap-1 text-[11px] text-on-surface-muted shrink-0">
                    <input
                      type="checkbox"
                      checked={newOverrideForceYtdlp}
                      onChange={(e) => setNewOverrideForceYtdlp(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-border-strong bg-canvas text-primary"
                    />
                    yt-dlp
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const d = newOverrideDomain.trim().toLowerCase();
                      if (!d) return;
                      update("domain_overrides", [
                        ...(draft.domain_overrides ?? []).filter((o) => o.domain !== d),
                        {
                          domain: d,
                          max_threads: Number(newOverrideThreads) || undefined,
                          force_ytdlp: newOverrideForceYtdlp,
                        },
                      ]);
                      setNewOverrideDomain("");
                    }}
                    className="h-8 px-3 rounded-lg bg-surface-active border border-border text-label-sm text-on-surface"
                  >
                    Add
                  </button>
                </div>
                {(draft.domain_overrides ?? []).map((rule) => (
                  <div
                    key={rule.domain}
                    className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-canvas border border-border font-mono text-[11.5px]"
                  >
                    <span className="text-on-surface">{rule.domain}</span>
                    <div className="flex items-center gap-2 text-on-surface-muted">
                      <span>{rule.max_threads ?? "default"}T</span>
                      {rule.force_ytdlp && <span className="text-accent">yt-dlp</span>}
                      <button
                        type="button"
                        onClick={() =>
                          update(
                            "domain_overrides",
                            draft.domain_overrides.filter((o) => o.domain !== rule.domain)
                          )
                        }
                        className="hover:text-error"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Section 4f: Post-Download & Queue Actions */}
          <section id="settings-post-actions" className="col-span-6 bg-surface border border-border rounded-2xl overflow-hidden flex flex-col">
            <header className="px-4 py-3 border-b border-border flex items-center justify-between bg-canvas">
              <div className="flex items-center gap-2">
                <Icon name="power_settings_new" className="text-sm text-primary" />
                <h2 className="font-title text-title-md text-on-surface">
                  Post-Download Actions
                </h2>
              </div>
            </header>
            <div className="divide-y divide-border">
              <div className="p-4 flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="font-label text-label-md text-on-surface">
                    When All Downloads Finish
                  </span>
                  <span className="font-body text-body-sm text-on-surface-muted">
                    Power actions show a 30s cancelable countdown toast
                  </span>
                </div>
                <select
                  value={draft.post_all_downloads_action}
                  onChange={(e) =>
                    update(
                      "post_all_downloads_action",
                      e.target.value as AppSettings["post_all_downloads_action"]
                    )
                  }
                  className="h-8 px-2.5 rounded-lg bg-canvas border border-border text-on-surface text-label-md"
                >
                  <option value="none">Do Nothing</option>
                  <option value="sound">Play Sound</option>
                  <option value="sleep">Sleep PC</option>
                  <option value="hibernate">Hibernate</option>
                  <option value="shutdown">Shutdown</option>
                </select>
              </div>
              <div className="p-4 flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="font-label text-label-md text-on-surface">
                    Auto-Cleanup Completed List
                  </span>
                  <span className="font-body text-body-sm text-on-surface-muted">
                    Remove completed entries older than X days (never deletes files)
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={365}
                    disabled={!draft.auto_cleanup_completed}
                    value={draft.auto_cleanup_days}
                    onChange={(e) => update("auto_cleanup_days", Number(e.target.value))}
                    className="w-16 h-8 px-2 rounded-lg bg-canvas border border-border font-mono text-mono-md text-on-surface disabled:opacity-40"
                  />
                  <Toggle
                    checked={draft.auto_cleanup_completed}
                    label="Auto-Cleanup Completed List"
                    onChange={(v) => update("auto_cleanup_completed", v)}
                  />
                </div>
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
