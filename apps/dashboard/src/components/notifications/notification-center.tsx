"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { MdOutlineNotificationsNone, MdSettings, MdInbox } from "react-icons/md";
import { HiOutlineArchiveBox } from "react-icons/hi2";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useNotifications } from "@/hooks/use-notifications";
import { useUnreadCountContext } from "@/components/notifications/unread-count-provider";
import { cn } from "@/lib/utils";
import {
  dismissNotifications,
  markNotificationsRead,
  markAllNotificationsRead,
} from "@/lib/api/api-client";
import { getNotificationHref } from "@/lib/notification-routes";
import type { UserNotification } from "@/types/notifications";

function timeAgo(dateStr: string): string {
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  const diffMs = now - then;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin} minutes ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} hours ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays} days ago`;
  return new Date(dateStr).toLocaleDateString();
}

function EmptyState({ description }: { description: string }) {
  return (
    <div className="h-[460px] flex items-center justify-center flex-col space-y-4">
      <div className="w-12 h-12 rounded-full bg-accent flex items-center justify-center">
        <MdInbox className="w-[18px] h-[18px]" />
      </div>
      <p className="text-[#606060] text-sm">{description}</p>
    </div>
  );
}

function NotificationRow({
  notification,
  onNavigate,
  onArchive,
}: {
  notification: UserNotification;
  onNavigate: () => void;
  onArchive?: (id: string) => void;
}) {
  const router = useRouter();
  const href = getNotificationHref(notification);

  const handleClick = () => {
    if (href) {
      onNavigate();
      router.push(href);
    }
  };

  return (
    <div className="flex items-center gap-3 px-4 py-2.5">
      <button
        type="button"
        onClick={handleClick}
        className="flex items-center gap-3 flex-1 text-left"
      >
        <div className="h-9 w-9 shrink-0 flex items-center justify-center border rounded-full">
          <MdOutlineNotificationsNone size={16} />
        </div>
        <div className="flex flex-col gap-0.5 min-w-0">
          <p
            className={cn(
              "text-sm leading-tight truncate",
              notification.is_unread && "font-medium",
            )}
          >
            {notification.title}
          </p>
          {notification.body && (
            <p className="text-xs leading-tight text-foreground/70 truncate">
              {notification.body}
            </p>
          )}
          <span className="text-xs leading-tight text-[#606060]">
            {timeAgo(notification.created_at)}
          </span>
        </div>
      </button>
      {onArchive && (
        <div>
          <Button
            size="icon"
            variant="secondary"
            className="rounded-full bg-transparent dark:hover:bg-[#1A1A1A] hover:bg-[#F6F6F3]"
            onClick={() => onArchive(notification.id)}
            title="Archive"
          >
            <HiOutlineArchiveBox size={16} />
          </Button>
        </div>
      )}
    </div>
  );
}

export function NotificationCenter() {
  const [isOpen, setOpen] = useState(false);
  const router = useRouter();
  const { notifications, isLoading, refetch } = useNotifications({ limit: 50 });
  const { count, refresh: refreshCount } = useUnreadCountContext();

  const { inbox, archive } = useMemo(() => {
    const inbox: UserNotification[] = [];
    const archive: UserNotification[] = [];
    for (const n of notifications) {
      if (n.dismissed_at) archive.push(n);
      else inbox.push(n);
    }
    return { inbox, archive };
  }, [notifications]);

  const hasUnread = count > 0;

  const handleArchive = useCallback(
    async (id: string) => {
      try {
        await dismissNotifications([id]);
        refetch();
        refreshCount();
      } catch {
        // ignore
      }
    },
    [refetch, refreshCount],
  );

  const handleArchiveAll = useCallback(async () => {
    try {
      const ids = inbox.map((n) => n.id);
      if (ids.length === 0) return;
      await dismissNotifications(ids);
      refetch();
      refreshCount();
    } catch {
      // ignore
    }
  }, [inbox, refetch, refreshCount]);

  // Mark all as seen when opening (clears the dot)
  const handleOpenChange = useCallback(
    (open: boolean) => {
      setOpen(open);
      if (open) {
        // Prefetch the settings page so clicking the gear feels instant
        router.prefetch("/settings/notifications");
      }
      if (open && hasUnread) {
        const unreadIds = inbox.filter((n) => n.is_unread).map((n) => n.id);
        if (unreadIds.length > 0) {
          markNotificationsRead(unreadIds)
            .then(() => {
              refetch();
              refreshCount();
            })
            .catch(() => {});
        }
      }
    },
    [hasUnread, inbox, refetch, refreshCount, router],
  );

  // suppress lint: markAllNotificationsRead imported for potential future use
  void markAllNotificationsRead;

  return (
    <Popover onOpenChange={handleOpenChange} open={isOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          className="rounded-full w-8 h-8 flex items-center relative"
          aria-label={`Notifications${hasUnread ? ` (${count} unread)` : ""}`}
          suppressHydrationWarning
        >
          {hasUnread && (
            <div
              data-testid="notification-dot"
              aria-hidden="true"
              className="w-1.5 h-1.5 bg-[#FFD02B] rounded-full absolute top-0 right-0"
            />
          )}
          <MdOutlineNotificationsNone size={16} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="h-[535px] w-screen md:w-[400px] p-0 overflow-hidden relative"
        align="end"
        sideOffset={10}
      >
        <Tabs defaultValue="inbox">
          <TabsList className="w-full justify-between !bg-transparent !backdrop-blur-none !shadow-none border-b !rounded-none h-12 px-4 py-0">
            <div className="flex">
              <TabsTrigger
                value="inbox"
                className="font-medium pl-0 pr-4 py-0 h-auto rounded-none data-[state=active]:!bg-transparent data-[state=active]:!shadow-none data-[state=active]:!backdrop-blur-none data-[state=active]:text-foreground text-muted-foreground focus-visible:outline-none focus-visible:ring-0"
              >
                Inbox
              </TabsTrigger>
              <TabsTrigger
                value="archive"
                className="font-medium px-0 py-0 h-auto rounded-none data-[state=active]:!bg-transparent data-[state=active]:!shadow-none data-[state=active]:!backdrop-blur-none data-[state=active]:text-foreground text-muted-foreground focus-visible:outline-none focus-visible:ring-0"
              >
                Archive
              </TabsTrigger>
            </div>
            <Link
              href="/settings/notifications"
              prefetch
              onClick={() => setOpen(false)}
            >
              <Button
                variant="ghost"
                size="icon"
                className="items-center justify-center transition-colors h-8 w-8 rounded-full bg-transparent hover:bg-accent"
              >
                <MdSettings size={16} />
              </Button>
            </Link>
          </TabsList>

          <TabsContent value="inbox" className="relative mt-0">
            {!isLoading && inbox.length === 0 && (
              <EmptyState description="No new notifications" />
            )}

            {!isLoading && inbox.length > 0 && (
              <ScrollArea className="pb-12 h-[485px]">
                <div className="divide-y">
                  {inbox.map((n) => (
                    <NotificationRow
                      key={n.id}
                      notification={n}
                      onNavigate={() => setOpen(false)}
                      onArchive={handleArchive}
                    />
                  ))}
                </div>
              </ScrollArea>
            )}

            {!isLoading && inbox.length > 0 && (
              <div className="h-12 w-full absolute bottom-0 flex items-center justify-center border-t bg-popover pb-3">
                <button
                  type="button"
                  onClick={handleArchiveAll}
                  className="text-sm font-medium text-foreground hover:text-foreground/80 transition-colors px-3 py-1"
                >
                  Archive all
                </button>
              </div>
            )}
          </TabsContent>

          <TabsContent value="archive" className="mt-0">
            {!isLoading && archive.length === 0 && (
              <EmptyState description="Nothing in the archive" />
            )}

            {!isLoading && archive.length > 0 && (
              <ScrollArea className="h-[490px]">
                <div className="divide-y">
                  {archive.map((n) => (
                    <NotificationRow
                      key={n.id}
                      notification={n}
                      onNavigate={() => setOpen(false)}
                    />
                  ))}
                </div>
              </ScrollArea>
            )}
          </TabsContent>
        </Tabs>
      </PopoverContent>
    </Popover>
  );
}
