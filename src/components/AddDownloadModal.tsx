import React, { useState } from "react";
import { Icon } from "./Icon";
import { api } from "../services/tauriApi";
import type { AddDownloadRequest, AppSettings } from "../types/download";

interface Props {
  settings: AppSettings;
  onClose: () => void;
  onSubmit: (req: AddDownloadRequest) => Promise<void>;
}

const LABEL = "font-label text-label-sm text-on-surface-muted uppercase";
const INPUT =
  "w-full h-8 bg-canvas border border-border focus:border-primary focus:ring-0 text-on-surface placeholder:text-on-surface-subtle font-mono text-mono-md px-2";
const BTN_2 =
  "inline-flex items-center gap-2 h-8 px-3 bg-canvas text-on-surface border border-border hover:bg-surface-hover hover:border-border-strong font-label text-label-md transition-colors duration-state-change ease-state-change";
const BTN_1 =
  "inline-flex items-center gap-2 h-8 px-3 bg-primary text-on-primary font-label text-label-sm uppercase hover:opacity-90 disabled:opacity-50 transition-opacity duration-state-change ease-state-change";

export const AddDownloadModal: React.FC<Props> = ({ settings, onClose, onSubmit }) => {
  const [url, setUrl] = useState("");
  const [filename, setFilename] = useState("");
  const [saveDir, setSaveDir] = useState(settings.default_save_dir);
  const [connections, setConnections] = useState(settings.default_connections);
  const [cookieHeader, setCookieHeader] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleBrowse = async () => {
    const picked = await api.pickFolder(saveDir);
    if (picked) setSaveDir(picked);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) {
      setErr("Please enter a download URL.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const headers: Record<string, string> = {};
      if (cookieHeader.trim()) {
        headers["Cookie"] = cookieHeader.trim();
      }
      await onSubmit({
        url: url.trim(),
        filename: filename.trim() || undefined,
        save_dir: saveDir.trim() || undefined,
        connections,
        headers: Object.keys(headers).length ? headers : undefined,
      });
      onClose();
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div
        className="w-[520px] max-w-[92vw] bg-surface border border-border"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-9 px-4 border-b border-border bg-canvas flex items-center justify-between">
          <span className="font-label text-label-sm text-primary uppercase">New Download</span>
          <button
            type="button"
            onClick={onClose}
            title="Close"
            className="w-6 h-6 inline-flex items-center justify-center text-on-surface-muted hover:text-on-surface hover:bg-surface-hover border border-transparent hover:border-border"
          >
            <Icon name="close" className="text-sm" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className={LABEL}>URL</span>
            <input
              type="url"
              placeholder="https://example.com/file.zip"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              autoFocus
              required
              className={INPUT}
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className={LABEL}>Save Folder</span>
            <div className="flex gap-2">
              <input
                type="text"
                value={saveDir}
                onChange={(e) => setSaveDir(e.target.value)}
                className={INPUT}
              />
              <button type="button" className={BTN_2} onClick={handleBrowse}>
                <Icon name="folder_open" className="text-base" /> Browse
              </button>
            </div>
          </label>

          <div className="grid grid-cols-2 gap-4">
            <label className="flex flex-col gap-1.5">
              <span className={LABEL}>Custom Filename (optional)</span>
              <input
                type="text"
                placeholder="Auto-detect from server"
                value={filename}
                onChange={(e) => setFilename(e.target.value)}
                className={INPUT}
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className={LABEL}>
                Connections <span className="font-mono text-primary">{connections}</span>
              </span>
              <input
                type="range"
                min={1}
                max={32}
                value={connections}
                onChange={(e) => setConnections(Number(e.target.value))}
                className="accent-primary h-8"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className={LABEL}>Cookie Header (optional)</span>
            <input
              type="text"
              placeholder="session=...; token=..."
              value={cookieHeader}
              onChange={(e) => setCookieHeader(e.target.value)}
              className={INPUT}
            />
          </label>

          {err && (
            <div className="px-3 py-2 bg-error-container border border-error text-on-error-container font-mono text-mono-sm">
              {err}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={BTN_2} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className={BTN_1} disabled={busy}>
              {busy ? "Starting..." : "Start Download"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
