"use client";

import { Search } from "lucide-react";
import { useSearch } from "@/components/search/search-provider";
import { Button } from "@/components/ui/button";

export function OpenSearchButton() {
  const { setOpen } = useSearch();

  return (
    <Button
      type="button"
      variant="ghost"
      data-track="Search Opened"
      onClick={() => setOpen(true)}
      className="group relative flex h-9 w-full min-w-[200px] items-center justify-start rounded-full border border-[var(--dashboard-hairline)]/50 bg-[var(--dashboard-panel-muted)] px-4 text-sm font-normal text-[var(--text-secondary)] shadow-none hover:bg-[var(--dashboard-panel-muted)] hover:text-[var(--text-secondary)] md:w-64"
      aria-label="Open search (Cmd+K)"
    >
      <Search className="mr-2 size-4 text-[var(--text-secondary)]" aria-hidden="true" />
      <span>Find anything...</span>
      <kbd className="pointer-events-none absolute right-2 top-1/2 hidden h-5 -translate-y-1/2 select-none items-center gap-0.5 rounded border border-[var(--dashboard-hairline)]/50 bg-[var(--bg-header)] px-1.5 text-[10px] font-medium text-[var(--text-secondary)] sm:flex">
        <span className="text-xs">⌘</span>K
      </kbd>
    </Button>
  );
}
