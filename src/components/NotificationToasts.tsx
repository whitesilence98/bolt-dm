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
  primary: "border-primary",
  success: "border-border",
  error: "border-error",
  warning: "border-border",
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
  primary: "h-6 px-2 bg-primary text-on-primary border border-primary font-label text-label-sm hover:opacity-90",
  success:
    "h-6 px-2 bg-success-container text-on-success-container border border-success font-label text-label-sm hover:opacity-90",
  error:
    "h-6 px-2 bg-error-container text-on-error-container border border-error font-label text-label-sm hover:opacity-90",
  warning:
    "h-6 px-2 bg-warning-container text-on-warning-container border border-warning font-label text-label-sm hover:opacity-90",
  secondary:
    "h-6 px-2 bg-canvas text-on-surface-muted border border-border hover:bg-surface-hover hover:text-on-surface font-label text-label-sm",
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
          className={`pointer-events-auto bg-surface border ${BORDER_BY_TONE[toast.tone]} p-3 flex flex-col gap-2`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className={`w-2 h-2 ${DOT_BY_TONE[toast.tone]} shrink-0`} aria-hidden="true" />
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
              className="text-on-surface-subtle hover:text-on-surface w-5 h-5 inline-flex items-center justify-center shrink-0"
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
