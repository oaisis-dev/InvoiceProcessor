"use client";

import { useMemo } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  Info,
  type LucideIcon,
} from "lucide-react";
import { useNotifications } from "@/hooks/use-notifications";
import { getNotificationHref } from "@/lib/notification-routes";
import type {
  NotificationSeverity,
  UserNotification,
} from "@/types/notifications";
import { cn } from "@/lib/utils";

// Financial-news chyron: compact full-width strip, dense monochrome items
// with restrained severity-coded accents, seamless right-to-left marquee.

const SEVERITY_ORDER: Record<NotificationSeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

const SEVERITY_ICONS: Record<NotificationSeverity, LucideIcon> = {
  critical: AlertCircle,
  warning: AlertTriangle,
  info: Info,
};

const SEVERITY_COLORS: Record<NotificationSeverity, string> = {
  critical: "text-red-500",
  warning: "text-amber-500",
  info: "text-muted-foreground",
};

function relativeTime(dateStr: string): string {
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  const diffMs = now - then;
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d`;
  return new Date(dateStr).toLocaleDateString();
}

export function sortBySeverity(
  notifications: UserNotification[],
): UserNotification[] {
  return [...notifications].sort((a, b) => {
    const severityDelta =
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (severityDelta !== 0) return severityDelta;
    return (
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  });
}

interface TickerItemProps {
  notification: UserNotification;
}

function TickerItem({ notification }: TickerItemProps) {
  const Icon = SEVERITY_ICONS[notification.severity];
  const color = SEVERITY_COLORS[notification.severity];
  const href = getNotificationHref(notification) ?? "/notifications";

  return (
    <Link
      href={href}
      className="group flex shrink-0 items-center gap-1.5 px-3 text-[11px] text-foreground/90 hover:text-foreground transition-colors"
      aria-label={notification.title}
    >
      <Icon
        className={cn("size-3 shrink-0", color)}
        aria-hidden="true"
      />
      <span className="font-medium tabular-nums">
        {notification.title}
      </span>
      <span className="text-muted-foreground/60 tabular-nums">
        {relativeTime(notification.created_at)}
      </span>
    </Link>
  );
}

interface NotificationTickerProps {
  className?: string;
  limit?: number;
  /** Fixed left-side label, e.g. "ALERTS". Pass null/empty to hide. */
  brandLabel?: string | null;
}

export function NotificationTicker({
  className,
  limit = 10,
  brandLabel = "ALERTS",
}: NotificationTickerProps) {
  const { notifications } = useNotifications({ limit: 20 });

  const items = useMemo(() => {
    return sortBySeverity(notifications.filter((n) => !n.dismissed_at)).slice(
      0,
      limit,
    );
  }, [notifications, limit]);

  if (items.length === 0) {
    return null;
  }

  // Duplicate the list so the marquee loops seamlessly — the translate-x: -50%
  // keyframe lands exactly at the start of the second copy.
  const needsScroll = items.length > 2;
  const loop = needsScroll ? [...items, ...items] : items;

  return (
    <div
      className={cn(
        "relative flex h-9 w-full items-stretch overflow-hidden rounded-md border border-border bg-muted/40 text-foreground",
        className,
      )}
      aria-label="Recent notifications"
    >
      {/* Fixed brand badge on the left */}
      {brandLabel && (
        <>
          <div className="flex shrink-0 items-center bg-foreground/[0.04] px-3">
            <span className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
              {brandLabel}
            </span>
          </div>
          <div
            aria-hidden="true"
            className="w-px shrink-0 self-stretch bg-border"
          />
        </>
      )}

      {/* Marquee viewport */}
      <div className="relative flex-1 overflow-hidden">
        {/* Edge fades use the same token as the strip background so they blend */}
        <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-10 bg-gradient-to-r from-muted/60 to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-10 bg-gradient-to-l from-muted/60 to-transparent" />

        <div
          className={cn(
            "flex h-full items-center whitespace-nowrap will-change-transform",
            needsScroll &&
              "animate-[chyron-scroll_45s_linear_infinite] hover:[animation-play-state:paused] motion-reduce:animate-none motion-reduce:flex-wrap",
          )}
        >
          {loop.map((n, idx) => (
            <TickerItem key={`${n.id}-${idx}`} notification={n} />
          ))}
        </div>
      </div>

      <style jsx>{`
        @keyframes chyron-scroll {
          from { transform: translate3d(0, 0, 0); }
          to { transform: translate3d(-50%, 0, 0); }
        }
      `}</style>
    </div>
  );
}
