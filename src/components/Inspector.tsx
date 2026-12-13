import React from "react";
import { Icon } from "./Icon";
import type { DownloadTask } from "../types/download";
import { formatRate, formatShort, formatSize } from "../utils/format";

interface Props {
  task: DownloadTask | null;
  open: boolean;
  onToggle: () => void;
  history: number[];
}

const LABEL = "font-label text-label-sm text-on-surface-muted uppercase";

function graph(history: number[]) {
  const W = 260;
  const H = 88;
  const max = Math.max(...history, 1);
  if (history.length < 2) {
    const line = `0,${H - 4} ${W},${H - 4}`;
    return { line, area: `0,${H} ${line} ${W},${H}` };
  }
  const line = history
    .map((v, i) => {
      const x = (i * W) / (history.length - 1);
      const y = H - 4 - (v / max) * (H - 24);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return { line, area: `0,${H} ${line} ${W},${H}` };
}

export const Inspector: React.FC<Props> = ({ task, open, onToggle, history }) => {
  const segs = task ? [...task.segments].sort((a, b) => a.start - b.start) : [];
  const total = task?.total_size ?? 0;
  const live =
    task && task.status === "downloading" ? segs.filter((s) => !s.done).length : 0;
  const conns = task ? Math.min(live, task.connections) : 0;
  const peak = Math.max(0, ...history);
  const g = graph(history);

  return (
    <section
      aria-label="Selected download telemetry inspector"
      className="bg-surface border-t border-border shrink-0"
    >
      <div className="h-9 px-4 border-b border-border flex items-center justify-between gap-4 bg-canvas">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-label text-label-sm text-primary uppercase shrink-0">
            Telemetry Inspector
          </span>
          <span className="text-border" aria-hidden="true">|</span>
          <span className="font-mono text-mono-md text-on-surface truncate">
            {task ? task.filename || task.url : "No transfer selected"}
          </span>
          {task && (
            <span className="font-mono text-mono-sm text-on-surface-muted shrink-0 tabular-nums">
              {conns}/{task.connections} Connections
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="inline-flex items-center gap-1 px-2 py-1 text-on-surface-muted hover:text-on-surface hover:bg-surface-hover border border-transparent hover:border-border transition-colors duration-state-change ease-state-change"
        >
          <span className="font-label text-label-sm uppercase">{open ? "Collapse" : "Expand"}</span>
          <Icon name={open ? "keyboard_arrow_down" : "keyboard_arrow_up"} className="text-sm" />
        </button>
      </div>

      {open && task && (
        <div className="p-4 grid grid-cols-12 gap-4">
          {/* Segments */}
          <div className="col-span-5 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className={LABEL}>Multi-Connection Segments ({task.connections} Threads)</span>
              <span className="font-mono text-mono-sm text-primary tabular-nums">
                {total > 0 ? `Range: ${formatSize(total / Math.max(1, task.connections))}/chunk` : "Range: --"}
              </span>
            </div>
            <div className="grid grid-cols-8 gap-1.5 bg-canvas border border-border p-2 content-start min-h-[76px]">
              {segs.length === 0 && (
                <span className="col-span-8 font-mono text-mono-sm text-on-surface-subtle">
                  No segment data
                </span>
              )}
              {segs.map((s, i) => {
                const len = s.end - s.start + 1;
                const w = len > 0 ? Math.min(100, (s.downloaded / len) * 100) : 0;
                return (
                  <div key={s.id} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-mono-sm text-on-surface-subtle">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      {s.done ? (
                        <span className="font-mono text-mono-sm text-success tabular-nums">DONE</span>
                      ) : (
                        <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                          {formatShort(s.downloaded)}
                        </span>
                      )}
                    </div>
                    <div className="h-2 bg-surface-hover border border-border">
                      <div
                        className={`h-full ${s.done ? "bg-success" : "bg-primary"}`}
                        style={{ width: `${s.done ? 100 : w}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Throughput */}
          <div className="col-span-3 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className={LABEL}>Throughput (60s)</span>
              <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                Peak {formatRate(peak)}
              </span>
            </div>
            <div className="flex-1 bg-canvas border border-border p-2 flex flex-col justify-between min-h-0">
              <svg viewBox="0 0 260 88" className="w-full h-full" preserveAspectRatio="none" aria-label="60 second download speed graph">
                <line x1="0" y1="22" x2="260" y2="22" stroke="#232933" strokeWidth="1" />
                <line x1="0" y1="44" x2="260" y2="44" stroke="#232933" strokeWidth="1" />
                <line x1="0" y1="66" x2="260" y2="66" stroke="#232933" strokeWidth="1" />
                <polygon points={g.area} fill="#003641" opacity="0.55" />
                <polyline points={g.line} fill="none" stroke="#00D8FF" strokeWidth="1.5" />
              </svg>
              <div className="flex items-center justify-between pt-1 border-t border-border">
                <span className="font-mono text-mono-sm text-on-surface-subtle tabular-nums">-60s</span>
                <span className="font-mono text-mono-sm text-on-surface-subtle tabular-nums">-30s</span>
                <span className="font-mono text-mono-sm text-primary tabular-nums">NOW</span>
              </div>
            </div>
          </div>

          {/* Metadata */}
          <div className="col-span-4 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className={LABEL}>Transfer Metadata</span>
              <span className="font-mono text-mono-sm text-success">
                {task.supports_range ? "HTTP Range" : "Single Stream"}
              </span>
            </div>
            <dl className="bg-canvas border border-border divide-y divide-border flex-1 flex flex-col justify-between">
              <div className="px-3 py-1.5 flex items-center justify-between gap-3">
                <dt className="font-label text-label-sm text-on-surface-muted shrink-0">Source URL</dt>
                <dd className="font-mono text-mono-sm text-on-surface truncate text-right select-text" title={task.url}>
                  {task.url}
                </dd>
              </div>
              <div className="px-3 py-1.5 flex items-center justify-between gap-3">
                <dt className="font-label text-label-sm text-on-surface-muted shrink-0">Save Directory</dt>
                <dd className="font-mono text-mono-sm text-on-surface truncate text-right select-text" title={task.save_dir}>
                  {task.save_dir}
                </dd>
              </div>
              <div className="px-3 py-1.5 flex items-center justify-between gap-3">
                <dt className="font-label text-label-sm text-on-surface-muted shrink-0">Connections / Resume</dt>
                <dd className="font-mono text-mono-sm text-on-surface tabular-nums text-right">
                  {task.connections} • Resume: {task.supports_range ? "Yes" : "No"}
                </dd>
              </div>
              {/* TODO(unwired): checksum verification */}
              <div className="px-3 py-1.5 flex items-center justify-between gap-3">
                <dt className="font-label text-label-sm text-on-surface-muted shrink-0">SHA-256 Checksum</dt>
                <dd className="font-mono text-mono-sm text-primary truncate text-right">--</dd>
              </div>
            </dl>
          </div>
        </div>
      )}
    </section>
  );
};
