import React from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Icon } from "./Icon";

interface Props {
  appName: string;
  search: string;
  onSearchChange: (v: string) => void;
  onNewDownload: () => void;
  onShowAll: () => void;
  onOpenSettings: () => void;
  unreadNotifications: number;
  notificationsOpen: boolean;
  onToggleNotifications: () => void;
}

const MENU_BTN =
  "text-[13px] font-medium text-on-surface-muted hover:text-on-surface transition-colors px-1 py-0.5 rounded";

export const TopBar: React.FC<Props> = ({
  appName,
  search,
  onSearchChange,
  onNewDownload,
  onShowAll,
  onOpenSettings,
  unreadNotifications,
  notificationsOpen,
  onToggleNotifications,
}) => {
  const handleClose = () => {
    try {
      getCurrentWindow().close().catch(console.error);
    } catch {}
  };
  const handleMinimize = () => {
    try {
      getCurrentWindow().minimize().catch(console.error);
    } catch {}
  };
  const handleMaximize = () => {
    try {
      getCurrentWindow().toggleMaximize().catch(console.error);
    } catch {}
  };

  return (
    <header className="bg-canvas border-b border-border/70 shrink-0 z-20 select-none">
      {/* Row 1: Custom Frameless Title Bar */}
      <div
        data-tauri-drag-region
        className="h-10 px-5 flex items-center justify-between"
      >
        <div
          data-tauri-drag-region
          className="flex items-center gap-2.5 pointer-events-none"
        >
          <span
            className="w-5 h-5 rounded-full bg-gradient-to-br from-emerald-400 via-cyan-400 to-blue-500 flex items-center justify-center shadow-[0_0_10px_rgba(45,212,191,0.35)]"
            aria-hidden="true"
          >
            <Icon name="bolt" className="text-[#0B1018] text-[13px]" />
          </span>
          <span className="font-title text-[13px] font-medium text-on-surface/90 tracking-tight">
            {appName} 0.1.0
          </span>
        </div>

        {/* Window controls: Minimize, Maximize, Close */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleMinimize}
            title="Minimize"
            aria-label="Minimize window"
            className="w-3 h-3 rounded-full bg-[#FFBD2E] hover:brightness-110 transition-all"
          />
          <button
            type="button"
            onClick={handleMaximize}
            title="Maximize"
            aria-label="Maximize window"
            className="w-3 h-3 rounded-full bg-[#27C93F] hover:brightness-110 transition-all"
          />
          <button
            type="button"
            onClick={handleClose}
            title="Close"
            aria-label="Close window"
            className="w-3 h-3 rounded-full bg-[#FF5F56] hover:brightness-110 transition-all"
          />
        </div>
      </div>

      {/* Row 2: Menu Bar + Search in the List */}
      <div className="h-12 px-5 pb-2 flex items-center justify-between gap-4">
        <nav aria-label="Application menu" className="flex items-center gap-5">
          <button type="button" onClick={onNewDownload} className={MENU_BTN}>
            Tasks
          </button>
          <button type="button" onClick={onNewDownload} className={MENU_BTN}>
            File
          </button>
          <button type="button" onClick={onShowAll} className={MENU_BTN}>
            Downloads
          </button>
          <button type="button" onClick={onToggleNotifications} className={MENU_BTN}>
            View
          </button>
          <button type="button" onClick={onOpenSettings} className={MENU_BTN}>
            Help
          </button>
        </nav>

        <div className="flex items-center gap-2.5">
          <label className="flex items-center h-9 w-64 bg-surface border border-border rounded-xl px-3.5 gap-2.5 focus-within:border-primary/70 transition-colors">
            <Icon name="search" className="text-base text-on-surface-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search in the List"
              aria-label="Search in the List"
              className="w-full bg-transparent border-none p-0 text-[13px] text-on-surface placeholder:text-on-surface-subtle focus:outline-none focus:ring-0"
            />
            {search && (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                aria-label="Clear search"
                className="text-on-surface-subtle hover:text-on-surface"
              >
                <Icon name="close" className="text-sm" />
              </button>
            )}
          </label>

          <button
            type="button"
            onClick={onToggleNotifications}
            title="Notifications"
            aria-label={
              unreadNotifications > 0
                ? `Notifications (${unreadNotifications} unread)`
                : "Notifications"
            }
            aria-expanded={notificationsOpen}
            className={`relative w-9 h-9 rounded-xl border flex items-center justify-center transition-colors ${
              notificationsOpen
                ? "bg-surface-active border-primary text-on-surface"
                : "bg-surface border-border text-on-surface-muted hover:text-on-surface hover:bg-surface-hover"
            }`}
          >
            <Icon name="notifications" className="text-base" />
            {unreadNotifications > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-primary text-on-primary font-mono text-[10px] font-semibold flex items-center justify-center">
                {unreadNotifications > 9 ? "9+" : unreadNotifications}
              </span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
};
