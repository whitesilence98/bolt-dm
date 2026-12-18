import React, { useState } from "react";
import { Icon } from "./Icon";

export type CategoryKey = "video" | "archives" | "software" | "documents" | "audio";

export type View =
  | "all"
  | "active"
  | "completed"
  | "failed"
  | "settings"
  | `cat:${CategoryKey}`;

export interface Counts {
  all: number;
  active: number;
  completed: number;
  failed: number;
  categories: Record<CategoryKey, number>;
}

interface Props {
  view: View;
  onView: (v: View) => void;
  counts: Counts;
  driveLabel: string;
  diskSpace: { total_bytes: number; free_bytes: number } | null;
  showDiskWidget?: boolean;
  onOpenStorageSettings?: () => void;
}

const CATEGORIES: [CategoryKey, string, string][] = [
  ["audio", "music_note", "Music"],
  ["archives", "folder_zip", "Compressed"],
  ["video", "videocam", "Videos"],
  ["software", "desktop_windows", "Apps"],
  ["documents", "description", "Documents"],
];

export const Sidebar: React.FC<Props> = ({
  view,
  onView,
  counts,
  driveLabel,
  diskSpace,
  showDiskWidget = true,
  onOpenStorageSettings,
}) => {
  const [allExpanded, setAllExpanded] = useState(true);

  const usedPct =
    diskSpace && diskSpace.total_bytes > 0
      ? Math.min(
          100,
          Math.max(
            0,
            Math.round(
              ((diskSpace.total_bytes - diskSpace.free_bytes) /
                diskSpace.total_bytes) *
                100
            )
          )
        )
      : 0;

  // Semi-circle arc (radius = 44, circumference = pi * 44 ≈ 138.23)
  const arcLen = Math.PI * 44;
  const dashOffset = arcLen * (1 - usedPct / 100);
  const moodIcon =
    usedPct >= 85
      ? "sentiment_dissatisfied"
      : usedPct >= 65
        ? "sentiment_neutral"
        : "sentiment_satisfied";

  return (
    <aside
      aria-label="Download filters"
      className="bg-canvas border-r border-border/70 p-4 flex flex-col justify-between gap-4 min-h-0 overflow-y-auto"
    >
      {/* Top Navigation Card */}
      <div className="bg-surface/80 border border-border rounded-2xl p-3 flex flex-col gap-1">
        {/* All Downloads collapsible header */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => onView("all")}
            className={`flex-1 flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors ${
              view === "all"
                ? "bg-surface-active text-on-surface-active"
                : "text-on-surface hover:bg-surface-hover"
            }`}
          >
            <Icon name="folder_open" className="text-[17px] text-on-surface-muted" />
            <span className="font-label text-[13px] font-medium">All Downloads</span>
          </button>
          <button
            type="button"
            onClick={() => setAllExpanded((v) => !v)}
            aria-label={allExpanded ? "Collapse categories" : "Expand categories"}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-on-surface-muted hover:text-on-surface hover:bg-surface-hover"
          >
            <Icon
              name={allExpanded ? "expand_less" : "expand_more"}
              className="text-base"
            />
          </button>
        </div>

        {/* Nested categories */}
        {allExpanded && (
          <ul className="pl-5 flex flex-col gap-0.5 mt-0.5 mb-1.5">
            {CATEGORIES.map(([key, icon, label]) => {
              const active = view === `cat:${key}`;
              const count = counts.categories[key];
              return (
                <li key={key}>
                  <button
                    type="button"
                    onClick={() => onView(`cat:${key}`)}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-left transition-colors ${
                      active
                        ? "bg-surface-active text-on-surface-active"
                        : "text-on-surface-muted hover:text-on-surface hover:bg-surface-hover"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon name={icon} className="text-[15px]" />
                      <span className="font-label text-[12.5px]">{label}</span>
                    </span>
                    {count > 0 && (
                      <span className="font-mono text-[11px] text-on-surface-subtle tabular-nums">
                        {count}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {/* In Progress */}
        <button
          type="button"
          onClick={() => onView("active")}
          className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-left transition-colors ${
            view === "active"
              ? "bg-surface-active text-on-surface-active"
              : "text-on-surface-muted hover:text-on-surface hover:bg-surface-hover"
          }`}
        >
          <span className="flex items-center gap-2.5">
            <Icon name="folder_special" className="text-[17px]" />
            <span className="font-label text-[13px] font-medium">In Progress</span>
          </span>
          <span className="flex items-center gap-1.5">
            {counts.active > 0 && (
              <span className="font-mono text-[11px] text-accent tabular-nums">
                {counts.active}
              </span>
            )}
            <Icon name="expand_more" className="text-sm text-on-surface-subtle" />
          </span>
        </button>

        {/* Completed */}
        <button
          type="button"
          onClick={() => onView("completed")}
          className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-left transition-colors ${
            view === "completed"
              ? "bg-surface-active text-on-surface-active"
              : "text-on-surface-muted hover:text-on-surface hover:bg-surface-hover"
          }`}
        >
          <span className="flex items-center gap-2.5">
            <Icon name="folder_copy" className="text-[17px]" />
            <span className="font-label text-[13px] font-medium">Completed</span>
          </span>
          <span className="flex items-center gap-1.5">
            {counts.completed > 0 && (
              <span className="font-mono text-[11px] text-on-surface-subtle tabular-nums">
                {counts.completed}
              </span>
            )}
            <Icon name="expand_more" className="text-sm text-on-surface-subtle" />
          </span>
        </button>

        {/* Failed */}
        {counts.failed > 0 && (
          <button
            type="button"
            onClick={() => onView("failed")}
            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-left transition-colors ${
              view === "failed"
                ? "bg-surface-active text-on-surface-active"
                : "text-on-surface-muted hover:text-on-surface hover:bg-surface-hover"
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Icon name="error_outline" className="text-[17px] text-error" />
              <span className="font-label text-[13px] font-medium">Failed</span>
            </span>
            <span className="font-mono text-[11px] text-error tabular-nums">
              {counts.failed}
            </span>
          </button>
        )}
      </div>

      {/* Bottom Disk Space Card */}
      {showDiskWidget && (
      <div className="bg-surface/90 border border-border rounded-2xl p-4 flex flex-col items-center gap-3 shrink-0">
        <div className="w-full flex items-center justify-between">
          <span className="flex items-center gap-2 text-on-surface">
            <Icon name="dns" className="text-base text-on-surface-muted" />
            <span className="font-label text-[13px] font-medium">Disk Space</span>
          </span>
          <button
            type="button"
            onClick={() => onView("settings")}
            title="Storage settings"
            aria-label="Storage settings"
            className="text-on-surface-muted hover:text-on-surface"
          >
            <Icon name="more_horiz" className="text-base" />
          </button>
        </div>

        {/* Semi-circular glowing curve gauge with centered mood icon */}
        <div className="relative flex flex-col items-center w-full pt-1">
          <svg viewBox="0 0 120 66" className="w-36 h-[74px] overflow-visible">
            <defs>
              <linearGradient id="diskGaugeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#2DD4BF" />
                <stop offset="50%" stopColor="#6366F1" />
                <stop offset="100%" stopColor="#EC4899" />
              </linearGradient>
            </defs>
            {/* Background track */}
            <path
              d="M 16 58 A 44 44 0 0 1 104 58"
              fill="none"
              stroke="#262633"
              strokeWidth="11"
              strokeLinecap="round"
            />
            {/* Active gradient curve */}
            <path
              d="M 16 58 A 44 44 0 0 1 104 58"
              fill="none"
              stroke="url(#diskGaugeGrad)"
              strokeWidth="11"
              strokeLinecap="round"
              strokeDasharray={arcLen}
              strokeDashoffset={dashOffset}
            />
          </svg>

          {/* Centered mood face inside the curve */}
          <div className="absolute bottom-2 flex items-center justify-center">
            <span className="w-7 h-7 rounded-full bg-amber-400/20 flex items-center justify-center">
              <Icon name={moodIcon} className="text-[22px] text-amber-400" />
            </span>
          </div>

          <div className="w-full flex items-center justify-between px-4 -mt-1 text-[10px] font-mono text-on-surface-subtle">
            <span>0%</span>
            <span>100%</span>
          </div>
        </div>

        <div className="text-center -mt-1">
          <div className="font-mono text-[18px] font-semibold text-on-surface tabular-nums">
            {diskSpace ? `${usedPct}%` : "—"}
          </div>
          <div
            className="font-mono text-[11px] text-on-surface-muted truncate max-w-[180px]"
            title={driveLabel}
          >
            {driveLabel}
          </div>
        </div>

        <button
          type="button"
          onClick={() => (onOpenStorageSettings ? onOpenStorageSettings() : onView("settings"))}
          className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#2DD4BF] via-[#6366F1] to-[#A855F7] text-white font-label text-[13px] font-medium hover:opacity-90 transition-opacity shadow-[0_4px_20px_rgba(139,92,246,0.28)]"
        >
          Storage Settings
        </button>
      </div>
      )}
    </aside>
  );
};
