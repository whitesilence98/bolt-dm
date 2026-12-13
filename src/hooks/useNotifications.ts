import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AppNotification, NotificationPrefs } from "../types/notification";
import { playNotificationSound, sendOsNotification } from "../utils/notify";

const STORAGE_KEY = "bolt-dm:event-log";
const MAX_LOG_ITEMS = 100;
const MAX_VISIBLE_TOASTS = 4;

function loadStoredEvents(): AppNotification[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_LOG_ITEMS) : [];
  } catch {
    return [];
  }
}

export type NewNotificationInput = Omit<AppNotification, "id" | "timestamp" | "read">;

export function useNotifications() {
  const [events, setEvents] = useState<AppNotification[]>(loadStoredEvents);
  const [toasts, setToasts] = useState<AppNotification[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(events.slice(0, MAX_LOG_ITEMS)));
    } catch {
      // Ignore storage quota errors
    }
  }, [events]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushNotification = useCallback(
    (
      input: NewNotificationInput,
      options?: { showToast?: boolean; prefs?: NotificationPrefs }
    ) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const item: AppNotification = {
        ...input,
        id,
        timestamp: Date.now(),
        read: false,
      };

      setEvents((prev) => [item, ...prev].slice(0, MAX_LOG_ITEMS));

      const showToast = options?.showToast ?? true;
      if (showToast) {
        setToasts((prev) => [item, ...prev].slice(0, MAX_VISIBLE_TOASTS));
        const ttl = item.tone === "error" ? 10000 : 6000;
        const timer = setTimeout(() => {
          timersRef.current.delete(id);
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, ttl);
        timersRef.current.set(id, timer);
      }

      if (options?.prefs?.sound) {
        const soundKind =
          item.tone === "success" ? "complete" : item.tone === "error" ? "error" : "info";
        playNotificationSound(soundKind);
      }

      if (options?.prefs?.os && document.hidden) {
        sendOsNotification(`Bolt DM — ${item.badge}`, `${item.title}\n${item.meta}`);
      }
    },
    []
  );

  const markRead = useCallback((id: string) => {
    setEvents((prev) => prev.map((e) => (e.id === id ? { ...e, read: true } : e)));
  }, []);

  const markAllRead = useCallback(() => {
    setEvents((prev) => prev.map((e) => (e.read ? e : { ...e, read: true })));
  }, []);

  const clearLog = useCallback(() => {
    setEvents([]);
  }, []);

  const unreadCount = useMemo(
    () => events.reduce((acc, e) => acc + (e.read ? 0 : 1), 0),
    [events]
  );

  return {
    events,
    toasts,
    unreadCount,
    pushNotification,
    dismissToast,
    markRead,
    markAllRead,
    clearLog,
  };
}
