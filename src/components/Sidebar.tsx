import React from "react";
import { Icon } from "./Icon";
import { formatSize } from "../utils/format";

export type CategoryKey = "video" | "archives" | "software" | "documents" | "audio";

export type View =
  | "all"
  | "active"
  | "queued"
  | "completed"
  | "failed"
  | "settings"
  | `cat:${CategoryKey}`;

export interface Counts {
  all: number;
  active: number;
  queued: number;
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
  nightlyScheduleEnabled: boolean;
  nightlyStart: string;
}

const ROW_ON = "bg-surface-active text-on-surface-active border-primary";
const ROW_OFF =
  "text-on-surface-muted hover:bg-surface-hover hover:text-on-surface border-transparent";
const Q_BTN =
  "w-full h-7 px-2 flex items-center justify-between text-on-surface-muted hover:bg-surface-hover hover:text-on-surface text-left transition-colors duration-state-change ease-state-change";

export const Sidebar: React.FC<Props> = ({
  view,
  onView,
  counts,
  driveLabel,
  diskSpace,
  nightlyScheduleEnabled,
  nightlyStart,
}) => {
  const usedPct = diskSpace
    ? Math.round(((diskSpace.total_bytes - diskSpace.free_bytes) / diskSpace.total_bytes) * 100)
    : 0;

  const filter = (
    key: Exclude<View, "settings">,
    label: string,
    icon: string,
    iconTone: string,
    count: number,
    countCls: string,
    badge = false
  ) => (
    <li key={key}>
      <button
        type="button"
        onClick={() => onView(key)}
        className={`w-full h-8 px-2 flex items-center justify-between border-l-2 text-left transition-colors duration-state-change ease-state-change ${
          view === key ? ROW_ON : ROW_OFF
        }`}
      >
        <span className="flex items-center gap-2">
          <Icon name={icon} className={`text-sm ${iconTone}`} />
          <span className="font-label text-label-md">{label}</span>
        </span>
        {badge && count > 0 ? (
          <span
            role="status"
            className="inline-flex items-center justify-center px-1.5 py-0.5 bg-primary-container border border-primary text-on-primary-container"
          >
            <span className="font-mono text-mono-sm tabular-nums">{count}</span>
          </span>
        ) : (
          <span className={`font-mono text-mono-sm tabular-nums ${countCls}`}>{count}</span>
        )}
      </button>
    </li>
  );

  return (
    <aside
      aria-label="Download filters and queues"
      className="bg-surface border-r border-border flex flex-col justify-between min-h-0"
    >
      <div className="p-3 flex flex-col gap-5 overflow-y-auto">
        {/* Status filters */}
        <section>
          <h2 className="px-2 mb-2 font-label text-label-sm text-on-surface-subtle uppercase">
            Transfers
          </h2>
          <ul className="flex flex-col gap-0.5">
            {filter("all", "All Downloads", "inbox", "text-primary", counts.all, "text-on-surface")}
            {filter("active", "Active", "downloading", "text-primary", counts.active, "text-on-surface-muted", true)}
            {filter("queued", "Queued", "schedule", "text-warning", counts.queued, "text-on-surface-muted")}
            {filter("completed", "Completed", "check_circle", "text-success", counts.completed, "text-on-surface-muted")}
            {filter(
              "failed",
              "Failed",
              "error",
              "text-error",
              counts.failed,
              counts.failed > 0 ? "text-error" : "text-on-surface-muted"
            )}
          </ul>
        </section>

        {/* Categories */}
        <section className="border-t border-border pt-4">
          <h2 className="px-2 mb-2 font-label text-label-sm text-on-surface-subtle uppercase">
            Categories
          </h2>
          <ul className="flex flex-col gap-0.5">
            {(
              [
                ["video", "movie", "Video"],
                ["archives", "folder_zip", "Archives"],
                ["software", "terminal", "Software"],
                ["documents", "description", "Documents"],
                ["audio", "audio_file", "Audio"],
              ] as [CategoryKey, string, string][]
            ).map(([key, icon, label]) => {
              const active = view === `cat:${key}`;
              const count = counts.categories[key];
              return (
                <li key={key}>
                  <button
                    type="button"
                    onClick={() => onView(`cat:${key}`)}
                    className={`w-full h-7 px-2 flex items-center justify-between border-l-2 text-left transition-colors duration-state-change ease-state-change ${
                      active ? ROW_ON : ROW_OFF
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Icon name={icon} className={`text-sm ${active ? "text-primary" : ""}`} />
                      <span className="font-label text-label-md">{label}</span>
                    </span>
                    {count > 0 && (
                      <span className="font-mono text-mono-sm text-on-surface-subtle tabular-nums">
                        {count}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        {/* Queues (TODO: unwired) */}
        <section className="border-t border-border pt-4">
          <h2 className="px-2 mb-2 font-label text-label-sm text-on-surface-subtle uppercase">
            Queues
          </h2>
          <ul className="flex flex-col gap-0.5">
            <li>
              <button type="button" onClick={() => onView("queued")} className={Q_BTN}>
                <span className="flex items-center gap-2">
                  <Icon name="queue" className="text-sm text-primary" />
                  <span className="font-label text-label-md">Main Queue</span>
                </span>
                <span className="font-mono text-mono-sm text-on-surface-subtle tabular-nums">
                  {counts.queued}
                </span>
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onView("settings")} className={Q_BTN}>
                <span className="flex items-center gap-2">
                  <Icon name="nights_stay" className="text-sm" />
                  <span className="font-label text-label-md">Nightly Schedule</span>
                </span>
                <span className="font-mono text-mono-sm text-on-surface-subtle tabular-nums">
                  {nightlyScheduleEnabled ? nightlyStart : "Off"}
                </span>
              </button>
            </li>
          </ul>
        </section>
      </div>

      {/* Storage footer */}
      <footer className="p-3 border-t border-border bg-canvas flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-col min-w-0">
            <span className="font-mono text-mono-sm text-on-surface tabular-nums">
              {diskSpace ? formatSize(diskSpace.free_bytes) : "--"} free on {driveLabel}
            </span>
            <span className="font-mono text-mono-sm text-on-surface-subtle tabular-nums">
              {diskSpace
                ? `${formatSize(diskSpace.total_bytes - diskSpace.free_bytes)} / ${formatSize(diskSpace.total_bytes)} used`
                : "-- / -- used"}
            </span>
          </div>
          <button
            type="button"
            aria-label={view === "settings" ? "Settings (Active)" : "Open settings"}
            aria-current={view === "settings" ? "page" : undefined}
            title="Settings (Ctrl+,)"
            onClick={() => onView("settings")}
            className={`inline-flex items-center justify-center w-7 h-7 border transition-colors duration-state-change ease-state-change shrink-0 ${
              view === "settings"
                ? "bg-primary-container text-primary border-primary"
                : "bg-surface text-on-surface-muted border-border hover:bg-surface-hover hover:text-on-surface"
            }`}
          >
            <Icon name="settings" className="text-sm" />
          </button>
        </div>
        <div className="w-full h-1 bg-surface-hover border border-border overflow-hidden">
          <div
            className={`h-full ${
              usedPct >= 95 ? "bg-error" : usedPct >= 85 ? "bg-warning" : "bg-on-surface-muted"
            }`}
            style={{ width: `${usedPct}%` }}
          />
        </div>
      </footer>
    </aside>
  );
};
