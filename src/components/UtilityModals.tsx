import React, { useEffect, useState } from "react";
import { Icon } from "./Icon";
import { api } from "../services/tauriApi";
import type { EngineHealthResult } from "../types/download";

interface BatchModalProps {
  onClose: () => void;
  onSubmit: (urls: string[]) => void;
}

export const BatchAddModal: React.FC<BatchModalProps> = ({ onClose, onSubmit }) => {
  const [text, setText] = useState("");
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^https?:\/\//i.test(l));

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#1A1A23] border border-[#2E2E3E] rounded-2xl shadow-[0_16px_48px_rgba(0,0,0,0.65)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="px-5 py-3.5 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Icon name="playlist_add" className="text-lg text-primary" />
            <h2 className="font-title text-title-md text-on-surface">Batch Add URLs</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-on-surface-muted hover:text-on-surface hover:bg-surface-hover"
          >
            <Icon name="close" className="text-base" />
          </button>
        </header>
        <div className="p-5 flex flex-col gap-3">
          <p className="text-[12.5px] text-on-surface-muted">
            Paste one HTTP/HTTPS URL per line. Each valid link will be added to Bolt DM.
          </p>
          <textarea
            rows={7}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={"https://example.com/file1.zip\nhttps://example.com/video.mp4"}
            className="w-full bg-canvas border border-border rounded-xl p-3 font-mono text-[12px] text-on-surface placeholder:text-on-surface-subtle focus:outline-none focus:border-primary focus:ring-0"
          />
          <div className="flex items-center justify-between pt-1">
            <span className="font-mono text-[11px] text-on-surface-subtle">
              {lines.length} valid URL{lines.length === 1 ? "" : "s"} detected
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-xl border border-border text-[13px] text-on-surface-muted hover:text-on-surface hover:bg-surface-hover"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={lines.length === 0}
                onClick={() => {
                  onSubmit(lines);
                  onClose();
                }}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#2DD4BF] via-[#6366F1] to-[#A855F7] text-white text-[13px] font-medium disabled:opacity-40"
              >
                Queue {lines.length || ""} URL{lines.length === 1 ? "" : "s"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const EngineHealthModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [health, setHealth] = useState<EngineHealthResult | null>(null);
  const [loading, setLoading] = useState(true);

  const probe = () => {
    setLoading(true);
    api
      .checkEngineHealth()
      .then(setHealth)
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    probe();
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[#1A1A23] border border-[#2E2E3E] rounded-2xl shadow-[0_16px_48px_rgba(0,0,0,0.65)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="px-5 py-3.5 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Icon name="monitor_heart" className="text-lg text-accent" />
            <h2 className="font-title text-title-md text-on-surface">Engine Health</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-on-surface-muted hover:text-on-surface hover:bg-surface-hover"
          >
            <Icon name="close" className="text-base" />
          </button>
        </header>
        <div className="p-5 flex flex-col gap-3 text-[13px]">
          {loading ? (
            <div className="py-6 text-center text-on-surface-muted font-mono text-[12px]">
              Probing local tools and extension bridge…
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between p-3 rounded-xl bg-canvas border border-border">
                <span className="text-on-surface-muted">yt-dlp</span>
                <span
                  className={`font-mono text-[12px] ${
                    health?.ytdlp_version ? "text-success" : "text-warning"
                  }`}
                >
                  {health?.ytdlp_version ?? "Not found in PATH"}
                </span>
              </div>
              <div className="flex items-center justify-between p-3 rounded-xl bg-canvas border border-border gap-3">
                <span className="text-on-surface-muted shrink-0">FFmpeg</span>
                <span
                  className={`font-mono text-[12px] truncate ${
                    health?.ffmpeg_version ? "text-success" : "text-warning"
                  }`}
                  title={health?.ffmpeg_version ?? undefined}
                >
                  {health?.ffmpeg_version ?? "Not found in PATH"}
                </span>
              </div>
              <div className="flex items-center justify-between p-3 rounded-xl bg-canvas border border-border">
                <span className="text-on-surface-muted">Extension Bridge</span>
                <span
                  className={`font-mono text-[12px] ${
                    health?.bridge_ok ? "text-success" : "text-error"
                  }`}
                >
                  {health?.bridge_ok ? `Online (${health.bridge_addr})` : "Offline"}
                </span>
              </div>
            </>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={probe}
              className="px-3.5 py-2 rounded-xl border border-border text-[12.5px] text-on-surface-muted hover:text-on-surface hover:bg-surface-hover"
            >
              Re-check
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-primary text-white text-[12.5px] font-medium"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const ShortcutsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const rows = [
    ["Ctrl + N", "Add New URL"],
    ["Ctrl + Shift + N", "Batch Add URLs"],
    ["Ctrl + V", "Paste & Start from Clipboard"],
    ["Ctrl + B", "Toggle Sidebar"],
    ["Ctrl + I", "Toggle Telemetry Inspector"],
    ["Ctrl + ,", "Open Engine Options"],
    ["Ctrl + O", "Open Containing Folder"],
    ["F2", "Rename Selected Output File"],
    ["Del", "Remove Selected from List"],
    ["Shift + Del", "Delete Selected File from Disk"],
  ];
  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[#1A1A23] border border-[#2E2E3E] rounded-2xl shadow-[0_16px_48px_rgba(0,0,0,0.65)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="px-5 py-3.5 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Icon name="keyboard" className="text-lg text-primary" />
            <h2 className="font-title text-title-md text-on-surface">Keyboard Shortcuts</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-on-surface-muted hover:text-on-surface hover:bg-surface-hover"
          >
            <Icon name="close" className="text-base" />
          </button>
        </header>
        <div className="p-4 flex flex-col gap-1.5">
          {rows.map(([key, label]) => (
            <div
              key={key}
              className="flex items-center justify-between px-3 py-1.5 rounded-lg hover:bg-surface-hover"
            >
              <span className="text-[13px] text-on-surface">{label}</span>
              <kbd className="px-2 py-0.5 rounded-md bg-canvas border border-border font-mono text-[11px] text-on-surface-muted">
                {key}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const AboutModal: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <div
    className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
    onClick={onClose}
  >
    <div
      className="w-full max-w-sm bg-[#1A1A23] border border-[#2E2E3E] rounded-2xl shadow-[0_16px_48px_rgba(0,0,0,0.65)] p-6 flex flex-col items-center text-center gap-3"
      onClick={(e) => e.stopPropagation()}
    >
      <span className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-400 via-cyan-400 to-purple-500 flex items-center justify-center shadow-[0_0_20px_rgba(139,92,246,0.4)]">
        <Icon name="bolt" className="text-[#0B1018] text-2xl" />
      </span>
      <h2 className="font-title text-title-lg text-on-surface">Bolt DM 0.1.0</h2>
      <p className="text-[12.5px] text-on-surface-muted">
        High-speed multi-part Rust + Tauri download manager with companion Chrome extension bridge.
      </p>
      <button
        type="button"
        onClick={onClose}
        className="mt-2 px-5 py-2 rounded-xl bg-primary text-white text-[13px] font-medium"
      >
        Close
      </button>
    </div>
  </div>
);

export const RenameModal: React.FC<{
  initialName: string;
  onClose: () => void;
  onConfirm: (newName: string) => void;
}> = ({ initialName, onClose, onConfirm }) => {
  const [name, setName] = useState(initialName);
  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[#1A1A23] border border-[#2E2E3E] rounded-2xl shadow-[0_16px_48px_rgba(0,0,0,0.65)] p-5 flex flex-col gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-title text-title-md text-on-surface">Rename Output File</h2>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus
          className="w-full h-10 px-3 rounded-xl bg-canvas border border-border text-[13px] text-on-surface focus:outline-none focus:border-primary focus:ring-0"
        />
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl border border-border text-[12.5px] text-on-surface-muted hover:text-on-surface"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!name.trim()}
            onClick={() => {
              onConfirm(name.trim());
              onClose();
            }}
            className="px-4 py-2 rounded-xl bg-primary text-white text-[12.5px] font-medium disabled:opacity-40"
          >
            Rename
          </button>
        </div>
      </div>
    </div>
  );
};
