"use client";

import { UserButton, useUser } from "@clerk/nextjs";
import { Search, ChevronDown } from "lucide-react";
import { NotificationBell } from "@/components/notification-bell";
import { ThemeToggle } from "@/components/theme-toggle";
import { Input } from "@/components/ui/input";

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

      {/* Center: search field (hidden on home page where search is in center column) */}
      {!hideSearch && (
        <div className="hidden sm:flex flex-1 max-w-lg mx-auto">
          <div className="relative w-full">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-[var(--text-secondary)]" aria-hidden="true" />
            <Input
              type="search"
              placeholder="Search invoices..."
              className="pl-10 rounded-full h-9 bg-[var(--dashboard-panel-muted)] border-transparent shadow-none"
            />
          </div>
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
