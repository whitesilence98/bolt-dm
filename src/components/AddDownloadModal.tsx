import React, { useState } from "react";
import { FolderOpen, X } from "lucide-react";
import { api } from "../services/tauriApi";
import type { AddDownloadRequest, AppSettings } from "../types/download";

interface Props {
  settings: AppSettings;
  onClose: () => void;
  onSubmit: (req: AddDownloadRequest) => Promise<void>;
}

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
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>New Download</h2>
          <button className="icon-btn" onClick={onClose} title="Close">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body">
          <label className="field">
            <span>URL</span>
            <input
              type="url"
              placeholder="https://example.com/file.zip"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              autoFocus
              required
            />
          </label>

          <label className="field">
            <span>Save Folder</span>
            <div className="input-row">
              <input
                type="text"
                value={saveDir}
                onChange={(e) => setSaveDir(e.target.value)}
              />
              <button type="button" className="btn-secondary" onClick={handleBrowse}>
                <FolderOpen size={15} /> Browse
              </button>
            </div>
          </label>

          <div className="grid-2">
            <label className="field">
              <span>Custom Filename (optional)</span>
              <input
                type="text"
                placeholder="Auto-detect from server"
                value={filename}
                onChange={(e) => setFilename(e.target.value)}
              />
            </label>

            <label className="field">
              <span>Connections ({connections})</span>
              <input
                type="range"
                min={1}
                max={32}
                value={connections}
                onChange={(e) => setConnections(Number(e.target.value))}
              />
            </label>
          </div>

          <label className="field">
            <span>Cookie Header (optional, for authenticated links)</span>
            <input
              type="text"
              placeholder="session=...; token=..."
              value={cookieHeader}
              onChange={(e) => setCookieHeader(e.target.value)}
            />
          </label>

          {err && <div className="error-banner">{err}</div>}

          <div className="modal-footer">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? "Starting..." : "Start Download"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
