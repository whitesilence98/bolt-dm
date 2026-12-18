import React, { useEffect, useState } from "react";
import type { DownloadTask } from "../types/download";
import { formatEta, formatRate, formatSize } from "../utils/format";
import { iconForFile } from "../utils/files";
import { Icon } from "./Icon";

function calcPct(downloaded: number, total: number | null): number {
  if (!total || total <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((downloaded / total) * 100)));
}

import type { ColumnKey, RowDensity } from "./TopBar";

interface Props {
  tasks: DownloadTask[];
  selectedId: string | null;
  checkedIds: Set<string>;
  onSelect: (id: string) => void;
  onToggleCheck: (id: string) => void;
  onToggleAll: () => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRemove: (id: string) => void;
  onReveal: (task: DownloadTask) => void;
  onCopy?: (task: DownloadTask) => void;
  onInspect?: (task: DownloadTask) => void;
  totalSpeed: number;
  visibleColumns?: Record<ColumnKey, boolean>;
  rowDensity?: RowDensity;
}

const CATEGORY_LABEL: Record<string, string> = {
  video: "Video",
  archives: "Archive",
  software: "App",
  documents: "Document",
  audio: "Audio",
  other: "File",
};

function formatDate(iso?: string | null): string {
  if (!iso) return "Today";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Today";
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}/${mm}/${dd}`;
}

export const TransferTable: React.FC<Props> = ({
  tasks,
  selectedId,
  checkedIds,
  onSelect,
  onToggleCheck,
  onToggleAll,
  onPause,
  onResume,
  onRemove,
  onReveal,
  onCopy,
  onInspect,
  totalSpeed,
  rowDensity = "comfortable",
}) => {
  const rowPad = rowDensity === "compact" ? "py-1.5" : "py-3";
  const [menu, setMenu] = useState<{ x: number; y: number; task: DownloadTask } | null>(
    null
  );

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
    };
  }, [menu]);

  const openContextMenu = (e: React.MouseEvent, task: DownloadTask) => {
    e.preventDefault();
    onSelect(task.id);
    const menuW = 224;
    const menuH = 290;
    const x = Math.min(e.clientX, window.innerWidth - menuW - 12);
    const y = Math.min(e.clientY, window.innerHeight - menuH - 12);
    setMenu({ x: Math.max(8, x), y: Math.max(8, y), task });
  };

  const allChecked = tasks.length > 0 && tasks.every((t) => checkedIds.has(t.id));

  return (
    <div className="flex flex-col h-full min-h-0 justify-between">
      <div className="flex-1 overflow-y-auto min-h-0 px-4">
        <table className="w-full border-separate border-spacing-y-1.5 text-left">
          <thead className="sticky top-0 bg-canvas z-10">
            <tr className="text-on-surface-muted font-label text-label-md">
              <th className="w-10 py-2.5 pl-3">
                <input
                  type="checkbox"
                  checked={allChecked}
                  onChange={onToggleAll}
                  aria-label="Select all downloads"
                  className="w-4 h-4 rounded border-border-strong bg-surface text-primary focus:ring-0 focus:ring-offset-0 cursor-pointer"
                />
              </th>
              <th className="py-2.5 px-2 font-medium">Name</th>
              <th className="py-2.5 px-3 font-medium w-28">Size</th>
              <th className="py-2.5 px-3 font-medium w-40">Status</th>
              <th className="py-2.5 px-3 font-medium w-28">Time Left</th>
              <th className="py-2.5 pr-4 pl-3 font-medium w-36 text-right">
                Last Modification
              </th>
            </tr>
          </thead>

          <tbody>
            {tasks.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-16 text-center text-on-surface-muted">
                  <div className="flex flex-col items-center gap-2">
                    <Icon name="inbox" className="text-3xl text-on-surface-subtle" />
                    <span className="font-body text-body-md">
                      No downloads in this view
                    </span>
                  </div>
                </td>
              </tr>
            ) : (
              tasks.map((task) => {
                const isSelected = task.id === selectedId;
                const isChecked = checkedIds.has(task.id);
                const percent = calcPct(task.downloaded, task.total_size);
                const isActive =
                  task.status === "downloading" ||
                  task.status === "probing" ||
                  task.status === "merging";
                const isCompleted = task.status === "completed";
                const isPaused = task.status === "paused";
                const isFailed =
                  task.status === "error" || task.status === "cancelled";

                return (
                  <tr
                    key={task.id}
                    onClick={() => onSelect(task.id)}
                    onContextMenu={(e) => openContextMenu(e, task)}
                    onDoubleClick={() => {
                      if (isCompleted) onReveal(task);
                      else if (isActive) onPause(task.id);
                      else if (isPaused) onResume(task.id);
                    }}
                    className={`group cursor-pointer transition-colors ${
                      isSelected
                        ? "bg-surface-hover"
                        : "hover:bg-surface/70"
                    }`}
                  >
                    <td
                      className={`${rowPad} pl-3 rounded-l-xl`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => onToggleCheck(task.id)}
                        aria-label={`Select ${task.filename}`}
                        className="w-4 h-4 rounded border-border-strong bg-surface text-primary focus:ring-0 focus:ring-offset-0 cursor-pointer"
                      />
                    </td>

                    {/* Name + Category subtitle */}
                    <td className="py-3 px-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-8 h-8 rounded-lg bg-surface-active flex items-center justify-center shrink-0 text-on-surface-muted">
                          <Icon name={iconForFile(task.filename)} className="text-lg" />
                        </span>
                        <div className="min-w-0">
                          <div
                            className="font-body text-body-md text-on-surface truncate max-w-[320px]"
                            title={task.filename}
                          >
                            {task.filename}
                          </div>
                          <div className="font-label text-label-sm text-on-surface-subtle">
                            {CATEGORY_LABEL[task.category] ?? "File"}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Size */}
                    <td className="py-3 px-3 font-mono text-mono-md text-on-surface-muted tabular-nums">
                      {task.total_size ? formatSize(task.total_size) : "—"}
                    </td>

                    {/* Status */}
                    <td className="py-3 px-3">
                      {isCompleted ? (
                        <span className="font-body text-body-sm text-on-surface-muted">
                          Complete
                        </span>
                      ) : isPaused ? (
                        <span className="inline-flex items-center gap-1.5 font-body text-body-sm text-on-surface-muted">
                          <Icon name="stop_circle" className="text-sm" />
                          Paused
                        </span>
                      ) : isFailed ? (
                        <span className="font-body text-body-sm text-error">
                          {task.status === "cancelled" ? "Cancelled" : "Failed"}
                        </span>
                      ) : (
                        <div className="flex flex-col gap-1 w-28">
                          <span className="font-mono text-mono-sm text-accent tabular-nums">
                            {percent}%
                          </span>
                          <div className="w-full h-1.5 rounded-full bg-surface-active overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-teal-400 via-indigo-400 to-purple-500 transition-all duration-150"
                              style={{ width: `${Math.max(4, percent)}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </td>

                    {/* Time Left */}
                    <td className="py-3 px-3 font-mono text-mono-md text-on-surface-muted tabular-nums">
                      {isActive && task.total_size
                        ? formatEta(Math.max(0, task.total_size - task.downloaded), task.speed_bps)
                        : "0 Sec"}
                    </td>

                    {/* Last Modification */}
                    <td className="py-3 pr-4 pl-3 rounded-r-xl font-mono text-mono-md text-on-surface-muted text-right tabular-nums">
                      {formatDate(task.created_at)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Right-click context menu */}
      {menu && (() => {
        const t = menu.task;
        const isCompleted = t.status === "completed";
        const isActive =
          t.status === "downloading" ||
          t.status === "probing" ||
          t.status === "merging";
        const canResume =
          t.status === "paused" || t.status === "error" || t.status === "cancelled";

        const ITEM =
          "w-full flex items-center gap-3 px-3.5 py-2 text-left text-[13px] text-on-surface hover:bg-surface-hover disabled:text-on-surface-subtle disabled:opacity-45 disabled:pointer-events-none transition-colors rounded-lg";

        return (
          <div
            role="menu"
            style={{ left: menu.x, top: menu.y }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-50 w-56 bg-[#1E1E28]/95 backdrop-blur-md border border-[#2E2E3E] rounded-2xl shadow-[0_14px_40px_rgba(0,0,0,0.65)] p-1.5 select-none"
          >
            <button
              type="button"
              role="menuitem"
              disabled={!isCompleted}
              onClick={() => {
                onReveal(t);
                setMenu(null);
              }}
              className={ITEM}
            >
              <Icon name="draft" className="text-[16px] text-on-surface-muted" />
              <span>Open</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onReveal(t);
                setMenu(null);
              }}
              className={ITEM}
            >
              <Icon name="folder_open" className="text-[16px] text-on-surface-muted" />
              <span>Open Folder</span>
            </button>

            <div className="my-1.5 border-t border-[#2A2A38]" />

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onCopy?.(t);
                setMenu(null);
              }}
              className={ITEM}
            >
              <Icon name="content_copy" className="text-[16px] text-on-surface-muted" />
              <span>Copy Download URL</span>
            </button>

            <div className="my-1.5 border-t border-[#2A2A38]" />

            <button
              type="button"
              role="menuitem"
              disabled={!canResume}
              onClick={() => {
                onResume(t.id);
                setMenu(null);
              }}
              className={ITEM}
            >
              <Icon name="play_arrow" className="text-[16px] text-on-surface-muted" />
              <span>Resume Download</span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={!isActive}
              onClick={() => {
                onPause(t.id);
                setMenu(null);
              }}
              className={ITEM}
            >
              <Icon name="stop_circle" className="text-[16px] text-on-surface-muted" />
              <span>Stop Download</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onRemove(t.id);
                setMenu(null);
              }}
              className={`${ITEM} hover:text-error`}
            >
              <Icon name="delete" className="text-[16px] text-on-surface-muted" />
              <span>Delete</span>
            </button>

            <div className="my-1.5 border-t border-[#2A2A38]" />

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onInspect?.(t);
                setMenu(null);
              }}
              className={ITEM}
            >
              <Icon name="info" className="text-[16px] text-on-surface-muted" />
              <span>Properties</span>
            </button>
          </div>
        );
      })()}

      {/* Bottom Footer Bar */}
      <footer className="h-11 px-7 border-t border-border/60 bg-canvas flex items-center justify-between shrink-0">
        <label className="inline-flex items-center gap-2.5 cursor-pointer text-on-surface-muted hover:text-on-surface">
          <input
            type="checkbox"
            checked={allChecked}
            onChange={onToggleAll}
            className="w-4 h-4 rounded border-border-strong bg-surface text-primary focus:ring-0 focus:ring-offset-0 cursor-pointer"
          />
          <span className="font-label text-body-sm">Select All</span>
        </label>

        <div className="flex items-center gap-4 font-mono text-mono-md text-on-surface-muted">
          <span className="inline-flex items-center gap-1.5">
            <Icon name="speed" className="text-base text-accent" />
            <span>Speed :</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-on-surface tabular-nums">
            <Icon name="arrow_circle_down" className="text-sm text-on-surface-subtle" />
            {formatRate(totalSpeed)}
          </span>
        </div>
      </footer>
    </div>
  );
};
