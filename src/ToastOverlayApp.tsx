import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { NotificationToasts } from "./components/NotificationToasts";
import { api } from "./services/tauriApi";
import type { AppNotification, NotificationActionType } from "./types/notification";

export const ToastOverlayApp: React.FC = () => {
  const [toasts, setToasts] = useState<AppNotification[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    const root = document.getElementById("root");
    if (root) root.style.background = "transparent";
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    api
      .onToastSync((next) => {
        setToasts(next);
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  useLayoutEffect(() => {
    if (toasts.length === 0) {
      api.syncToastWindow(false, 0).catch(console.error);
      return;
    }

    const sync = () => {
      const h = containerRef.current?.scrollHeight ?? 0;
      if (h > 0) {
        api.syncToastWindow(true, Math.ceil(h)).catch(console.error);
      }
    };

    sync();
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [toasts]);

  const handleDismiss = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    api.emitToastDismiss(id).catch(console.error);
  };

  const handleAction = (notification: AppNotification, action: NotificationActionType) => {
    setToasts((prev) => prev.filter((t) => t.id !== notification.id));
    api.emitToastAction({ notification, action }).catch(console.error);
  };

  return (
    <div ref={containerRef} className="w-full bg-transparent">
      <NotificationToasts
        toasts={toasts}
        onDismiss={handleDismiss}
        onAction={handleAction}
        embedded
      />
    </div>
  );
};
