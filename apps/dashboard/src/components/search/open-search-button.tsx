"use client";

import { MdSearch } from "react-icons/md";
import { useSearch } from "@/components/search/search-provider";

export function OpenSearchButton() {
  const { setOpen } = useSearch();

  return (
    <button
      type="button"
      data-track="Search Opened"
      onClick={() => setOpen(true)}
      className="group relative flex items-center h-[70px] flex-1 text-left text-sm text-muted-foreground font-normal no-drag bg-transparent outline-none cursor-pointer transition-colors hover:text-foreground"
      aria-label="Open search (Cmd+K)"
    >
      <MdSearch size={18} className="mr-2 shrink-0 transition-colors group-hover:text-foreground" />
      <span className="transition-colors group-hover:text-foreground">Find anything...</span>
      <kbd className="pointer-events-none ml-2 opacity-0 group-hover:opacity-100 transition-opacity hidden h-5 select-none items-center gap-1 border bg-accent px-1.5 text-[10px] font-medium sm:flex">
        <span className="text-xs">⌘</span>K
      </kbd>
    </button>
  );
}
