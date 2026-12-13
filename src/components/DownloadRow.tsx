import React from "react";
import {
  FolderOpen,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  XCircle,
  Zap,
} from "lucide-react";
import { api } from "../services/tauriApi";
import type { DownloadTask } from "../types/download";
import { formatBytes, formatEta, formatSpeed } from "../utils/format";

interface Props {
  task: DownloadTask;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onCancel: (id: string) => void;
  onRemove: (id: string) => void;
}

export const DownloadRow: React.FC<Props> = ({
  task,
  onPause,
  onResume,
  onCancel,
  onRemove,
}) => {
  const total = task.total_size ?? 0;
  const pct = total > 0 ? Math.min(100, (task.downloaded / total) * 100) : 0;
  const remaining = total > 0 ? Math.max(0, total - task.downloaded) : 0;

  const isRunning =
    task.status === "downloading" ||
    task.status === "probing" ||
    task.status === "queued" ||
    task.status === "merging";
  const canResume = task.status === "paused" || task.status === "error";

  const fullPath = `${task.save_dir}\\${task.filename}`;

  // Sort segments by byte start for the iconic IDM-style multi-segment bar
  const sortedSegs = [...task.segments].sort((a, b) => a.start - b.start);

  return (
    <div className={`dl-card status-${task.status}`}>
      <div className="dl-top">
        <div className="dl-title-wrap">
          <span className="dl-filename" title={task.filename || task.url}>
            {task.filename || task.url}
          </span>
          <span className={`badge badge-${task.status}`}>{task.status}</span>
          {task.supports_range && task.segments.length > 1 && (
            <span className="badge badge-seg" title="Multi-part dynamic segments">
              <Zap size={11} /> {task.segments.length} parts
            </span>
          )}
        </div>

        <div className="dl-actions">
          {isRunning && task.status !== "merging" && (
            <button
              className="icon-btn"
              onClick={() => onPause(task.id)}
              title="Pause"
            >
              <Pause size={15} />
            </button>
          )}
          {canResume && (
            <button
              className="icon-btn"
              onClick={() => onResume(task.id)}
              title="Resume"
            >
              {task.status === "error" ? <RotateCcw size={15} /> : <Play size={15} />}
            </button>
          )}
          {isRunning && task.status !== "merging" && (
            <button
              className="icon-btn"
              onClick={() => onCancel(task.id)}
              title="Cancel"
            >
              <XCircle size={15} />
            </button>
          )}
          {task.status === "completed" && (
            <button
              className="icon-btn"
              onClick={() => api.revealFile(fullPath)}
              title="Show in Folder"
            >
              <FolderOpen size={15} />
            </button>
          )}
          <button
            className="icon-btn danger"
            onClick={() => onRemove(task.id)}
            title="Remove from list"
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>

      {/* Overall progress bar */}
      <div className="progress-track">
        <div
          className="progress-fill"
          style={{ width: `${task.status === "completed" ? 100 : pct}%` }}
        />
      </div>

      {/* Per-segment visualizer (IDM-style) */}
      {total > 0 && sortedSegs.length > 1 && task.status !== "completed" && (
        <div className="segment-bar" title="Per-segment progress">
          {sortedSegs.map((seg) => {
            const segTotal = seg.end - seg.start + 1;
            const widthPct = (segTotal / total) * 100;
            const fillPct = segTotal > 0 ? Math.min(100, (seg.downloaded / segTotal) * 100) : 0;
            return (
              <div
                key={seg.id}
                className="segment-slot"
                style={{ width: `${widthPct}%` }}
              >
                <div
                  className={`segment-fill ${seg.done ? "done" : ""}`}
                  style={{ width: `${fillPct}%` }}
                />
              </div>
            );
          })}
        </div>
      )}

      <div className="dl-meta">
        <span>
          {formatBytes(task.downloaded)}
          {total > 0 ? ` / ${formatBytes(total)} (${pct.toFixed(1)}%)` : ""}
        </span>
        <div className="dl-stats">
          {task.status === "downloading" && (
            <>
              <span className="speed">{formatSpeed(task.speed_bps)}</span>
              <span className="eta">ETA {formatEta(remaining, task.speed_bps)}</span>
            </>
          )}
          {task.error && <span className="err-text">{task.error}</span>}
        </div>
      </div>
    </div>
  );
};
