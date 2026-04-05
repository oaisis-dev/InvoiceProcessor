"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";

export function DashboardSearchBar() {
  const [query, setQuery] = useState("");
  const router = useRouter();

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed) {
      router.push(`/invoices?search=${encodeURIComponent(trimmed)}`);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="w-full">
      <div className="relative">
        <Search
          className="absolute left-4 top-1/2 size-4 -translate-y-1/2 text-[var(--text-secondary)]"
          aria-hidden="true"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search invoices, vendors..."
          className="glass-warm h-11 w-full rounded-full pl-11 pr-4 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
        />
        <kbd className="absolute right-4 top-1/2 hidden -translate-y-1/2 rounded-md border border-[var(--dashboard-hairline)] bg-white/60 px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] sm:inline-block">
          /
        </kbd>
      </div>
    </form>
  );
}
