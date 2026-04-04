"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  AlertCircle,
  AlertTriangle,
  Info,
  type LucideIcon,
} from "lucide-react";
import { NotificationSheet } from "@/components/notification-sheet";
import { useNotifications } from "@/hooks/use-notifications";
import type {
  NotificationSeverity,
  UserNotification,
} from "@/types/notifications";
import { cn } from "@/lib/utils";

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
  info: "text-blue-500",
};

function relativeTime(dateStr: string): string {
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  const diffMs = now - then;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(dateStr).toLocaleDateString();
}

export function sortBySeverity(
  notifications: UserNotification[]
): UserNotification[] {
  return [...notifications].sort((a, b) => {
    const severityDelta =
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (severityDelta !== 0) return severityDelta;
    // Tiebreaker: newest first
    return (
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  });
}

interface TickerItemProps {
  notification: UserNotification;
  onClick: () => void;
}

function TickerItem({ notification, onClick }: TickerItemProps) {
  const Icon = SEVERITY_ICONS[notification.severity];
  const color = SEVERITY_COLORS[notification.severity];
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-shrink-0 items-center gap-2 rounded-full border border-border-input bg-white/40 px-3 py-1.5 text-[13px] text-text-primary transition-colors hover:bg-white/70"
    >
      <Icon className={cn("size-3.5 flex-shrink-0", color)} aria-hidden="true" />
      <span className="font-medium">{notification.title}</span>
      <span className="text-text-secondary">
        &middot; {relativeTime(notification.created_at)}
      </span>
    </button>
  );
}

interface NotificationTickerProps {
  className?: string;
  limit?: number;
}

export function NotificationTicker({
  className,
  limit = 5,
}: NotificationTickerProps) {
  const { notifications } = useNotifications({ limit: 20 });
  const [sheetOpen, setSheetOpen] = useState(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [shouldAnimate, setShouldAnimate] = useState(false);
  const [trackWidth, setTrackWidth] = useState(0);

  const top = useMemo(() => {
    return sortBySeverity(notifications).slice(0, limit);
  }, [notifications, limit]);

  useEffect(() => {
    if (!viewportRef.current || !trackRef.current || top.length === 0) {
      setShouldAnimate(false);
      return;
    }
    const viewportWidth = viewportRef.current.offsetWidth;
    const contentWidth = trackRef.current.scrollWidth;
    if (contentWidth > viewportWidth) {
      setShouldAnimate(true);
      setTrackWidth(contentWidth);
    } else {
      setShouldAnimate(false);
    }
  }, [top]);

  if (top.length === 0) {
    return null;
  }

  const handleClick = () => setSheetOpen(true);

  return (
    <>
      <div
        ref={viewportRef}
        className={cn(
          "relative overflow-hidden",
          className
        )}
        aria-label="Recent notifications"
      >
        {shouldAnimate ? (
          <motion.div
            ref={trackRef}
            className="flex w-max items-center gap-2"
            animate={{ x: [0, -trackWidth] }}
            transition={{
              duration: Math.max(20, top.length * 6),
              ease: "linear",
              repeat: Infinity,
            }}
          >
            {/* Duplicate items for a seamless loop */}
            {[...top, ...top].map((n, idx) => (
              <TickerItem
                key={`${n.id}-${idx}`}
                notification={n}
                onClick={handleClick}
              />
            ))}
          </motion.div>
        ) : (
          <div
            ref={trackRef}
            className="flex flex-wrap items-center gap-2"
          >
            {top.map((n) => (
              <TickerItem
                key={n.id}
                notification={n}
                onClick={handleClick}
              />
            ))}
          </div>
        )}
      </div>
      <NotificationSheet open={sheetOpen} onOpenChange={setSheetOpen} />
    </>
  );
}
