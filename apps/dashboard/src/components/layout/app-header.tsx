"use client";

import dynamic from "next/dynamic";
import { EnvironmentBadge } from "@/components/layout/beta-badge";
import { NotificationCenter } from "@/components/notifications/notification-center";
import { OpenSearchButton } from "@/components/search/open-search-button";

const UserButton = dynamic(
  () => import("@clerk/nextjs").then((m) => m.UserButton),
  {
    ssr: false,
    loading: () => <div className="h-8 w-8 rounded-full bg-[var(--bg-tertiary)]" />,
  },
);

interface AppHeaderProps {
  title: string;
  subtitle: string;
}

export function AppHeader({ title, subtitle }: AppHeaderProps) {
  return (
    <header
      className="flex h-[70px] items-center justify-between bg-background px-4 sm:px-6 border-b border-[var(--sidebar-border)]"
      aria-label={`${title} — ${subtitle}`}
    >
      {/* Left: search */}
      <OpenSearchButton />

      {/* Right: notification + avatar */}
      <div className="flex items-center gap-2 ml-auto">
        <EnvironmentBadge />
        <NotificationCenter />
        <UserButton
          appearance={{
            elements: {
              avatarBox: "h-8 w-8",
            },
          }}
        />
      </div>
    </header>
  );
}
