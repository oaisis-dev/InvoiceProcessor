"use client";

import { cn } from "@/lib/utils";
import type { UserNotification } from "@/types/notifications";
import {
  FileText,
  Users,
  Mail,
  Settings,
  AlertTriangle,
  AlertCircle,
  Info,
} from "lucide-react";

const CATEGORY_ICONS: Record<string, typeof FileText> = {
  invoice: FileText,
  member: Users,
  email: Mail,
  system: Settings,
  platform: Settings,
};

const SEVERITY_ICONS: Record<string, typeof Info> = {
  info: Info,
  warning: AlertTriangle,
  critical: AlertCircle,
};

const SEVERITY_COLORS: Record<string, string> = {
  info: "text-blue-500",
  warning: "text-amber-500",
  critical: "text-red-500",
};

function timeAgo(dateStr: string): string {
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

interface NotificationItemProps {
  notification: UserNotification;
  onMarkRead?: (id: string) => void;
  onDismiss?: (id: string) => void;
}

export function NotificationItem({
  notification,
  onMarkRead,
  onDismiss,
}: NotificationItemProps) {
  const CategoryIcon = CATEGORY_ICONS[notification.category] ?? FileText;
  const SeverityIcon = SEVERITY_ICONS[notification.severity] ?? Info;
  const severityColor = SEVERITY_COLORS[notification.severity] ?? "text-blue-500";

  const handleClick = () => {
    if (notification.is_unread && onMarkRead) {
      onMarkRead(notification.id);
    }
    if (notification.cta_url) {
      // Only navigate to same-origin URLs to prevent open redirect
      try {
        const url = new URL(notification.cta_url, window.location.origin);
        if (url.origin === window.location.origin) {
          window.location.href = url.href;
        }
      } catch {
        // Invalid URL — ignore
      }
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={handleClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleClick();
        }
      }}
      className={cn(
        "flex gap-3 px-4 py-3 transition-colors",
        notification.cta_url ? "cursor-pointer" : "cursor-default",
        notification.is_unread
          ? "bg-blue-50/50 hover:bg-blue-50/80"
          : "hover:bg-black/[0.02]"
      )}
    >
      {/* Icon */}
      <div className="flex-shrink-0 pt-0.5">
        <div
          className={cn(
            "flex h-8 w-8 items-center justify-center rounded-full",
            notification.is_unread ? "bg-blue-100" : "bg-gray-100"
          )}
        >
          <CategoryIcon className="h-4 w-4 text-[var(--text-secondary)]" />
        </div>
      </div>

      {/* Content */}
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p
            className={cn(
              "text-sm leading-snug",
              notification.is_unread
                ? "font-semibold text-[var(--text-primary)]"
                : "font-medium text-[var(--text-secondary)]"
            )}
          >
            {notification.title}
          </p>
          <SeverityIcon
            className={cn("h-3.5 w-3.5 flex-shrink-0 mt-0.5", severityColor)}
          />
        </div>
        {notification.body && (
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)] line-clamp-2">
            {notification.body}
          </p>
        )}
        <div className="mt-1 flex items-center gap-2">
          <span className="text-[11px] text-[var(--text-secondary)]/70">
            {timeAgo(notification.created_at)}
          </span>
          {notification.is_unread && (
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--primary)]" />
          )}
        </div>
      </div>

      {/* Dismiss button */}
      {onDismiss && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDismiss(notification.id);
          }}
          className="flex-shrink-0 self-start p-1 text-[var(--text-secondary)]/50 hover:text-[var(--text-secondary)] transition-colors"
          aria-label="Dismiss notification"
        >
          <span className="text-xs">&times;</span>
        </button>
      )}
    </div>
  );
}
