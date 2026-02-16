"use client";

import { Search, Bell } from "lucide-react";
import { UserButton } from "@clerk/nextjs";

interface AppHeaderProps {
  title: string;
  subtitle: string;
}

export function AppHeader({ title, subtitle }: AppHeaderProps) {
  return (
    <header className="flex h-16 items-center justify-between border-b border-[var(--border-glass)] bg-[var(--bg-header)] px-8">
      <div className="flex flex-col">
        <p className="text-[20px] font-semibold leading-[28px] tracking-[var(--tracking-tight)] text-[var(--text-primary)]">
          {title}
        </p>
        <p className="text-[14px] font-normal leading-[20px] tracking-[var(--tracking-normal)] text-[var(--text-secondary)]">
          {subtitle}
        </p>
      </div>

      <div className="flex items-center gap-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
            aria-hidden="true"
          />
          <input
            type="search"
            name="dashboard_search"
            autoComplete="off"
            inputMode="search"
            spellCheck={false}
            placeholder="Search invoices…"
            aria-label="Search invoices"
            className="h-9 w-64 rounded-[var(--radius-sm)] border border-white/30 bg-white/50 pl-10 pr-3 text-[14px] font-normal text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] outline-none transition-colors focus-visible:border-[var(--primary)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]/20"
          />
        </div>

        <button
          type="button"
          className="relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] transition-colors hover:bg-white/50"
          aria-label="Notifications"
        >
          <Bell className="h-4 w-4 text-[var(--text-secondary)]" />
          <span
            data-testid="notification-dot"
            aria-hidden="true"
            className="absolute left-6 top-1 h-2 w-2 rounded-full bg-[var(--primary)]"
          />
        </button>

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
