"use client";

import { useUser } from "@clerk/nextjs";
import { ChevronDown } from "lucide-react";
import dynamic from "next/dynamic";
import { NotificationBell } from "@/components/notification-bell";
import { OpenSearchButton } from "@/components/search/open-search-button";
import { ThemeToggle } from "@/components/theme-toggle";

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
  hideSearch?: boolean;
}

export function AppHeader({ title, subtitle, hideSearch }: AppHeaderProps) {
  const { user } = useUser();

  const displayName = user?.fullName ?? user?.firstName ?? "User";

  return (
    <header
      className="flex h-14 items-center justify-between bg-[var(--bg-header)] px-4 sm:px-6"
      aria-label={`${title} — ${subtitle}`}
    >
      {/* Left: sidebar toggle + page context */}
      <div className="flex items-center gap-3">
        <div className="flex flex-col">
          <h1 className="text-[15px] font-semibold leading-tight text-[var(--text-primary)]">
            {title}
          </h1>
          <span className="text-[12px] text-[var(--text-secondary)] leading-tight">
            {subtitle}
          </span>
        </div>
      </div>

      {/* Center: command-palette search trigger (hidden on home page where search is in center column) */}
      {!hideSearch && (
        <div className="hidden sm:flex flex-1 max-w-lg mx-auto">
          <OpenSearchButton />
        </div>
      )}

      {/* Right: theme toggle + notification + user */}
      <div className="flex items-center gap-3">
        <ThemeToggle />
        <NotificationBell />
        <div className="hidden md:flex items-center gap-2">
          <div className="flex flex-col items-end">
            <span className="text-[13px] font-medium text-[var(--text-primary)] leading-tight">
              {displayName}
            </span>
            <span className="text-[11px] uppercase tracking-wider font-medium text-[var(--text-secondary)] leading-tight">
              Admin
            </span>
          </div>
          <UserButton
            appearance={{
              elements: {
                avatarBox: "h-8 w-8",
              },
            }}
          />
          <ChevronDown className="size-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
        </div>
        <div className="md:hidden">
          <UserButton
            appearance={{
              elements: {
                avatarBox: "h-8 w-8",
              },
            }}
          />
        </div>
      </div>
    </header>
  );
}
