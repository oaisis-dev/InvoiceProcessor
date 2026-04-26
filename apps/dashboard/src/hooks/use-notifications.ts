"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSupabase } from "@/hooks/use-supabase";
import { getNotifications } from "@/lib/api/api-client";
import { getNotificationHref } from "@/lib/notification-routes";
import type { UserNotification, NotificationCategory } from "@/types/notifications";
import { toast } from "@/lib/toast";

// Module-level cache so notifications survive remounts (e.g. navigating
// away from Home and back). Realtime subscription keeps it fresh.
let _cachedNotifications: UserNotification[] | null = null;
let _cacheTimestamp = 0;
const CACHE_TTL_MS = 60_000; // 1 minute

/**
 * Fetches notifications and subscribes to Realtime for live updates.
 * On critical severity INSERT, shows a sonner toast.
 */
export function useNotifications(options?: {
  category?: NotificationCategory;
  unreadOnly?: boolean;
  limit?: number;
  /** Server-fetched data to use immediately, skipping the loading state. */
  initialData?: UserNotification[];
}) {
  const supabase = useSupabase();

  // Priority: initialData prop > module cache > empty
  const hasInitial = options?.initialData && options.initialData.length > 0;
  const hasFreshCache = _cachedNotifications !== null && Date.now() - _cacheTimestamp < CACHE_TTL_MS;
  const startData = hasInitial
    ? options.initialData!
    : hasFreshCache
      ? _cachedNotifications!
      : [];
  const [notifications, setNotifications] = useState<UserNotification[]>(startData);
  const [isLoading, setIsLoading] = useState(!hasInitial && !hasFreshCache);
  const isMountedRef = useRef(true);

  const fetchNotifications = useCallback(async () => {
    // Don't show loading spinner if we already have cached data
    if (!_cachedNotifications) setIsLoading(true);
    try {
      const result = await getNotifications({
        category: options?.category,
        unread_only: options?.unreadOnly,
        limit: options?.limit,
      });
      if (isMountedRef.current) {
        setNotifications(result.data);
        _cachedNotifications = result.data;
        _cacheTimestamp = Date.now();
      }
    } catch {
      // Keep existing data on error
    } finally {
      if (isMountedRef.current) {
        setIsLoading(false);
      }
    }
  }, [options?.category, options?.unreadOnly, options?.limit]);

  // Initial fetch
  useEffect(() => {
    isMountedRef.current = true;
    fetchNotifications();
    return () => {
      isMountedRef.current = false;
    };
  }, [fetchNotifications]);

  // Realtime subscription
  useEffect(() => {
    const channel = supabase
      .channel("notifications-list")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "user_notifications",
        },
        (payload: { new: Record<string, unknown> }) => {
          const notification = payload.new as unknown as UserNotification;

          // Add to list + update cache
          setNotifications((prev) => {
            const next = [notification, ...prev];
            _cachedNotifications = next;
            _cacheTimestamp = Date.now();
            return next;
          });

          // Critical severity toast
          if (notification.severity === "critical" && notification.is_unread) {
            const href = getNotificationHref(notification);
            toast.error(notification.title, {
              description: notification.body ?? undefined,
              action: href
                ? { label: "View", onClick: () => { window.location.href = href; } }
                : undefined,
            });
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "user_notifications",
        },
        (payload: { new: Record<string, unknown> }) => {
          const updated = payload.new as unknown as UserNotification;
          setNotifications((prev) => {
            const next = prev.map((n) => (n.id === updated.id ? updated : n));
            _cachedNotifications = next;
            _cacheTimestamp = Date.now();
            return next;
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase]);

  return { notifications, isLoading, refetch: fetchNotifications };
}
