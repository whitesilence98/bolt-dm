import React from "react";
import { Icon } from "./Icon";
import type {
  AppNotification,
  NotificationAction,
  NotificationActionType,
  NotificationTone,
} from "../types/notification";
import { formatTimeHMS } from "../utils/notify";

interface Props {
  toasts: AppNotification[];
  onDismiss: (id: string) => void;
  onAction: (notification: AppNotification, action: NotificationActionType) => void;
  embedded?: boolean;
}

const BORDER_BY_TONE: Record<NotificationTone, string> = {
  primary: "border-primary/60",
  success: "border-success/50",
  error: "border-error/60",
  warning: "border-warning/50",
};

const DOT_BY_TONE: Record<NotificationTone, string> = {
  primary: "bg-primary",
  success: "bg-success",
  error: "bg-error",
  warning: "bg-warning",
};

const BADGE_BY_TONE: Record<NotificationTone, string> = {
  primary: "text-primary",
  success: "text-success",
  error: "text-error",
  warning: "text-warning",
};

const ACTION_BTN_CLASS: Record<NotificationAction["variant"], string> = {
  primary:
    "h-7 px-3 rounded-lg bg-gradient-to-r from-[#2DD4BF] via-[#6366F1] to-[#A855F7] text-white font-label text-label-sm hover:opacity-90 transition-opacity",
  success:
    "h-7 px-3 rounded-lg bg-success-container text-on-success-container border border-success/50 font-label text-label-sm hover:opacity-90",
  error:
    "h-7 px-3 rounded-lg bg-error-container text-on-error-container border border-error/50 font-label text-label-sm hover:opacity-90",
  warning:
    "h-7 px-3 rounded-lg bg-warning-container text-on-warning-container border border-warning/50 font-label text-label-sm hover:opacity-90",
  secondary:
    "h-7 px-3 rounded-lg bg-canvas/80 text-on-surface-muted border border-border hover:bg-surface-hover hover:text-on-surface font-label text-label-sm transition-colors",
};

export const NotificationToasts: React.FC<Props> = ({
  toasts,
  onDismiss,
  onAction,
  embedded = false,
}) => {
  if (toasts.length === 0) return null;

  return (
    <section
      aria-label="Desktop toast notifications"
      aria-live="polite"
      className={
        embedded
          ? "w-full flex flex-col gap-2 select-none"
          : "fixed bottom-4 right-4 z-50 w-[380px] max-w-[calc(100vw-2rem)] flex flex-col gap-2 pointer-events-none"
      }
    >
      {toasts.map((toast) => (
        <article
          key={toast.id}
          className={`pointer-events-auto bg-[#1A1A23]/95 backdrop-blur-md border ${BORDER_BY_TONE[toast.tone]} rounded-2xl shadow-[0_12px_36px_rgba(0,0,0,0.55)] p-3.5 flex flex-col gap-2.5`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className={`w-2 h-2 rounded-full ${DOT_BY_TONE[toast.tone]} shrink-0`} aria-hidden="true" />
              <span className={`font-label text-label-sm ${BADGE_BY_TONE[toast.tone]} uppercase truncate`}>
                {toast.badge}
              </span>
              <span className="font-mono text-mono-sm text-on-surface-subtle tabular-nums shrink-0">
                {formatTimeHMS(toast.timestamp)}
              </span>
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => onDismiss(toast.id)}
              className="text-on-surface-subtle hover:text-on-surface hover:bg-surface-hover rounded-lg w-6 h-6 inline-flex items-center justify-center shrink-0 transition-colors"
            >
              <Icon name="close" className="text-sm" />
            </button>
          </div>

          <div className="flex flex-col gap-0.5 pl-4">
            <span className="font-body text-body-md text-on-surface truncate" title={toast.title}>
              {toast.title}
            </span>
            <span
              className={`font-mono text-mono-sm tabular-nums truncate ${
                toast.tone === "error" ? "text-error" : "text-on-surface-muted"
              }`}
              title={toast.meta}
            >
              {toast.meta}
            </span>
          </div>

          {toast.actions && toast.actions.length > 0 && (
            <div className="flex items-center gap-2 pl-4 pt-1">
              {toast.actions.map((act) => (
                <button
                  key={act.type}
                  type="button"
                  onClick={() => {
                    onAction(toast, act.type);
                    onDismiss(toast.id);
                  }}
                  className={ACTION_BTN_CLASS[act.variant]}
                >
                  {act.label}
                </button>
              ))}
            </div>
          )}
        </article>
      ))}
    </section>
  );
};
