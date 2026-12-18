import React, { useEffect, useMemo, useState } from "react";
import { Icon } from "./Icon";
import type {
  AppNotification,
  NotificationActionType,
  NotificationCategory,
  NotificationTone,
} from "../types/notification";
import { formatTimeHMS } from "../utils/notify";

type FilterTab = "all" | NotificationCategory;

interface Props {
  open: boolean;
  events: AppNotification[];
  unreadCount: number;
  onClose: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onClear: () => void;
  onAction: (notification: AppNotification, action: NotificationActionType) => void;
}

const TABS: Array<{ id: FilterTab; label: string }> = [
  { id: "all", label: "All" },
  { id: "transfer", label: "Transfers" },
  { id: "error", label: "Errors" },
  { id: "system", label: "System" },
];

const DOT_BY_TONE: Record<NotificationTone, string> = {
  primary: "bg-primary",
  success: "bg-success",
  error: "bg-error",
  warning: "bg-warning",
};

export const NotificationDrawer: React.FC<Props> = ({
  open,
  events,
  unreadCount,
  onClose,
  onMarkRead,
  onMarkAllRead,
  onClear,
  onAction,
}) => {
  const [filter, setFilter] = useState<FilterTab>("all");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const visibleEvents = useMemo(
    () => (filter === "all" ? events : events.filter((e) => e.category === filter)),
    [events, filter]
  );

  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 top-[88px] z-30 bg-canvas/50 backdrop-blur-[2px]"
        aria-hidden="true"
        onClick={onClose}
      />
      <section
        aria-label="Notification center event log"
        className="fixed top-[96px] right-4 bottom-4 z-40 w-[420px] max-w-[calc(100vw-2rem)] bg-[#1A1A23]/95 backdrop-blur-md border border-[#2E2E3E] rounded-2xl shadow-[0_16px_48px_rgba(0,0,0,0.65)] overflow-hidden flex flex-col"
      >
        {/* Drawer Header */}
        <header className="h-12 px-4 bg-canvas/70 border-b border-border flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <Icon name="notifications" className="text-base text-primary" />
            <h2 className="font-title text-title-md text-on-surface">Event Log</h2>
            <span className="px-2 py-0.5 rounded-full bg-primary-container border border-primary/50 font-mono text-mono-sm text-on-primary-container tabular-nums">
              {unreadCount}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onMarkAllRead}
              disabled={unreadCount === 0}
              className="font-label text-label-sm text-on-surface-muted hover:text-on-surface disabled:opacity-40"
            >
              Mark all read
            </button>
            <span className="text-border" aria-hidden="true">
              |
            </span>
            <button
              type="button"
              onClick={onClear}
              disabled={events.length === 0}
              className="font-label text-label-sm text-on-surface-muted hover:text-error disabled:opacity-40"
            >
              Clear
            </button>
            <button
              type="button"
              aria-label="Close event log"
              onClick={onClose}
              className="w-6 h-6 ml-1 inline-flex items-center justify-center text-on-surface-subtle hover:text-on-surface border border-transparent hover:border-border"
            >
              <Icon name="close" className="text-sm" />
            </button>
          </div>
        </header>

        {/* Filter Tabs */}
        <div
          className="px-4 py-2 border-b border-border flex items-center gap-1 bg-surface shrink-0"
          role="tablist"
          aria-label="Notification filters"
        >
          {TABS.map((t) => {
            const active = filter === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(t.id)}
                className={`px-2 py-1 font-label text-label-sm uppercase transition-colors duration-state-change ease-state-change ${
                  active
                    ? "bg-surface-active text-on-surface-active border border-border"
                    : "text-on-surface-muted hover:bg-surface-hover border border-transparent"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Event List */}
        <ul className="flex-1 overflow-y-auto divide-y divide-border">
          {visibleEvents.length === 0 ? (
            <li className="p-6 text-center font-mono text-mono-sm text-on-surface-subtle">
              No recent events
            </li>
          ) : (
            visibleEvents.map((ev) => {
              const metaText = `${formatTimeHMS(ev.timestamp)} • ${ev.logMeta ?? ev.meta}`;
              return (
                <li
                  key={ev.id}
                  onClick={() => {
                    if (!ev.read) onMarkRead(ev.id);
                  }}
                  className={`p-3 flex items-center justify-between gap-3 hover:bg-surface-hover transition-colors duration-state-change ease-state-change cursor-default ${
                    ev.read ? "" : "bg-surface-active"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-1.5 h-1.5 ${DOT_BY_TONE[ev.tone]} shrink-0`}
                      aria-hidden="true"
                    />
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span
                        className={`font-body text-body-md truncate ${
                          ev.read ? "text-on-surface-muted" : "text-on-surface"
                        }`}
                        title={ev.title}
                      >
                        {ev.title}
                      </span>
                      <span
                        className={`font-mono text-mono-sm tabular-nums truncate ${
                          ev.tone === "error" && !ev.read
                            ? "text-on-error-container"
                            : ev.read
                              ? "text-on-surface-subtle"
                              : "text-on-surface-muted"
                        }`}
                        title={metaText}
                      >
                        {metaText}
                      </span>
                    </div>
                  </div>

                  {ev.logAction ? (
                    <button
                      type="button"
                      aria-label={ev.logAction.label}
                      title={ev.logAction.label}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!ev.read) onMarkRead(ev.id);
                        onAction(ev, ev.logAction!.type);
                      }}
                      className={`w-6 h-6 inline-flex items-center justify-center border border-transparent hover:border-border shrink-0 ${
                        ev.logAction.tone === "primary"
                          ? "text-primary hover:bg-canvas"
                          : "text-on-surface-muted hover:text-on-surface"
                      }`}
                    >
                      <Icon name={ev.logAction.icon} className="text-sm" />
                    </button>
                  ) : ev.logStatusTag ? (
                    <span className="font-mono text-mono-sm text-success shrink-0">
                      {ev.logStatusTag}
                    </span>
                  ) : null}
                </li>
              );
            })
          )}
        </ul>
      </section>
    </>
  );
};
