import React from "react";
import { Icon } from "./Icon";
import { formatRate } from "../utils/format";

interface Props {
  appName: string;
  url: string;
  urlError: boolean;
  onUrlChange: (v: string) => void;
  onSubmit: () => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
  limitLabel: string;
  onOpenSettings: () => void;
  totalSpeed: number;
  speedHistory: number[];
  bridgeOk: boolean;
  onResumeAll: () => void;
  onPauseAll: () => void;
  unreadNotifications: number;
  notificationsOpen: boolean;
  onToggleNotifications: () => void;
}

const ICON_BTN =
  "inline-flex items-center justify-center w-8 h-8 bg-canvas border border-border hover:bg-surface-hover hover:border-border-strong focus-visible:outline focus-visible:outline-1 focus-visible:outline-primary transition-colors duration-state-change ease-state-change";

function sparkPoints(history: number[]): string {
  const w = 56;
  const h = 16;
  if (history.length < 2) return `0,${h - 3} ${w},${h - 3}`;
  const max = Math.max(...history, 1);
  return history
    .map((v, i) => {
      const x = (i * w) / (history.length - 1);
      const y = h - 3 - (v / max) * (h - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

export const TopBar: React.FC<Props> = ({
  appName,
  url,
  urlError,
  onUrlChange,
  onSubmit,
  inputRef,
  limitLabel,
  onOpenSettings,
  totalSpeed,
  speedHistory,
  bridgeOk,
  onResumeAll,
  onPauseAll,
  unreadNotifications,
  notificationsOpen,
  onToggleNotifications,
}) => (
  <header className="h-12 bg-surface border-b border-border px-4 flex items-center justify-between gap-4 shrink-0 z-20">
    {/* Left: wordmark + omnibar */}
    <div className="flex items-center gap-4 flex-1 min-w-0">
      <div className="flex items-center gap-2 shrink-0 pr-2 border-r border-border">
        <span className="w-4 h-4 bg-primary flex items-center justify-center" aria-hidden="true">
          <Icon name="bolt" className="text-on-primary text-xs" />
        </span>
        <span className="font-title text-title-md text-on-surface tracking-tight uppercase">
          {appName}
        </span>
      </div>

      <form
        className="flex items-center flex-1 max-w-md"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <label
          className={`flex items-center h-8 w-full bg-canvas border focus-within:border-primary px-2 gap-2 ${
            urlError ? "border-error" : "border-border"
          }`}
        >
          <Icon name="add_link" className="text-base text-primary" />
          <span className="sr-only font-label text-label-md">Add URL</span>
          <input
            ref={inputRef}
            type="text"
            inputMode="url"
            value={url}
            onChange={(e) => onUrlChange(e.target.value)}
            placeholder="Paste URL or batch links (Ctrl+N)..."
            className="w-full h-full bg-transparent border-none p-0 text-on-surface placeholder:text-on-surface-subtle font-mono text-mono-md focus:outline-none focus:ring-0"
          />
          <button
            type="submit"
            className="px-2 py-0.5 bg-primary text-on-primary font-label text-label-sm uppercase hover:opacity-90 transition-opacity duration-state-change ease-state-change shrink-0"
          >
            Fetch
          </button>
        </label>
      </form>
    </div>

    {/* Center: global transport controls */}
    <nav aria-label="Global transport controls" className="flex items-center gap-1 shrink-0">
      <button
        type="button"
        title="Resume All"
        aria-label="Resume all downloads"
        onClick={onResumeAll}
        className={`${ICON_BTN} text-primary`}
      >
        <Icon name="play_arrow" className="text-base" />
      </button>
      <button
        type="button"
        title="Pause All"
        aria-label="Pause all downloads"
        onClick={onPauseAll}
        className={`${ICON_BTN} text-on-surface`}
      >
        <Icon name="pause" className="text-base" />
      </button>
      {/* TODO(unwired): Stop All */}
      <button
        type="button"
        title="Stop All"
        aria-label="Stop all downloads"
        className={`${ICON_BTN} text-on-surface-muted hover:text-on-surface`}
      >
        <Icon name="stop" className="text-base" />
      </button>
      {/* TODO(unwired): Clear Completed */}
      <button
        type="button"
        title="Clear Completed"
        aria-label="Clear completed downloads"
        className={`${ICON_BTN} text-on-surface-muted hover:text-on-surface`}
      >
        <Icon name="cleaning_services" className="text-base" />
      </button>
    </nav>

    {/* Right: limiter, aggregate bandwidth, bridge status */}
    <div className="flex items-center gap-3 shrink-0">
      <button
        type="button"
        onClick={onOpenSettings}
        title="Speed limit (Settings)"
        className="inline-flex items-center gap-2 h-8 px-3 bg-canvas text-on-surface border border-border hover:bg-surface-hover hover:border-border-strong focus-visible:outline focus-visible:outline-1 focus-visible:outline-primary transition-colors duration-state-change ease-state-change"
      >
        <Icon name="speed" className="text-sm text-primary" />
        <span className="font-mono text-mono-md tabular-nums">{limitLabel}</span>
      </button>

      <div className="h-8 px-3 bg-canvas border border-border flex items-center gap-3">
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-mono-md text-primary tabular-nums">
            {formatRate(totalSpeed)}
          </span>
        </div>
        <svg width="56" height="16" viewBox="0 0 56 16" fill="none" aria-label="Aggregate throughput sparkline" className="shrink-0">
          <polyline points={sparkPoints(speedHistory)} stroke="#00D8FF" strokeWidth="1.5" fill="none" />
        </svg>
      </div>

      <div
        className="h-8 px-3 bg-canvas border border-border flex items-center gap-2"
        title="Local bridge for the browser extension (127.0.0.1:17890)"
      >
        <span
          role="status"
          aria-label={bridgeOk ? "Bridge active" : "Bridge offline"}
          className={`inline-block w-2 h-2 shrink-0 ${bridgeOk ? "bg-success" : "bg-error"}`}
        />
        <span className="font-label text-label-sm text-on-surface-muted whitespace-nowrap">
          {bridgeOk ? "Bridge Active" : "Bridge Offline"}
        </span>
      </div>

      <button
        type="button"
        onClick={onToggleNotifications}
        aria-label={`Event Log (${unreadNotifications} unread)`}
        aria-expanded={notificationsOpen}
        title="Event Log & Notifications"
        className={`h-8 px-2.5 bg-canvas border flex items-center gap-1.5 transition-colors duration-state-change ease-state-change focus-visible:outline focus-visible:outline-1 focus-visible:outline-primary ${
          notificationsOpen
            ? "border-primary text-primary bg-surface-active"
            : "border-border text-on-surface-muted hover:bg-surface-hover hover:border-border-strong hover:text-on-surface"
        }`}
      >
        <Icon
          name="notifications"
          className={`text-sm ${
            notificationsOpen || unreadNotifications > 0 ? "text-primary" : ""
          }`}
        />
        {unreadNotifications > 0 && (
          <span className="px-1 bg-primary-container border border-primary font-mono text-mono-sm text-on-primary-container tabular-nums">
            {unreadNotifications > 99 ? "99+" : unreadNotifications}
          </span>
        )}
      </button>
    </div>
  </header>
);
