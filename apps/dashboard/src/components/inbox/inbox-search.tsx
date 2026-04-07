"use client";

import { useRef, useState } from "react";
import { Search, X } from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useInboxFilterParams } from "@/hooks/use-inbox-filter-params";
import { cn } from "@/lib/utils";
import type { EmailIngestionStatus } from "@/types/database";

const STATUS_OPTIONS: { value: EmailIngestionStatus | ""; label: string }[] = [
  { value: "", label: "All statuses" },
  { value: "completed", label: "Completed" },
  { value: "processing", label: "Processing" },
  { value: "received", label: "Received" },
  { value: "pending", label: "Pending" },
  { value: "failed", label: "Failed" },
  { value: "other", label: "Other" },
];

export function InboxSearch() {
  const inputRef = useRef<HTMLInputElement>(null);
  const { params, setParams, hasFilter } = useInboxFilterParams();

  return (
    <div className="flex items-center gap-2">
      <div className="relative w-[260px]">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#555] pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          placeholder="Search"
          value={params.q ?? ""}
          onChange={(e) => setParams({ q: e.target.value || null })}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="h-9 w-full rounded-sm border border-[#2a2a2a] bg-transparent pl-9 pr-9 text-sm text-white placeholder:text-[#555] focus-visible:outline-none focus-visible:border-[#444]"
        />
        {params.q && (
          <button
            type="button"
            onClick={() => {
              setParams({ q: null });
              inputRef.current?.focus();
            }}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-[#555] hover:text-white"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            className={cn(
              "flex h-9 w-9 items-center justify-center rounded-sm border border-[#2a2a2a] bg-transparent text-[#555] transition-colors hover:bg-[#1a1a1a] hover:text-white",
              hasFilter && "text-white border-[#444]",
            )}
          >
            <svg width="14" height="14" viewBox="0 0 15 15" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M1 3h13M3 7.5h9M5.5 12h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={4}
            className="z-50 w-48 rounded-sm border border-[#2a2a2a] bg-[#141414] p-2 shadow-xl"
          >
            <p className="mb-1.5 px-1 text-xs font-medium text-[#666]">
              Status
            </p>
            {STATUS_OPTIONS.map((option) => (
              <DropdownMenu.Item
                key={option.value}
                onSelect={() =>
                  setParams({
                    status: option.value || null,
                  } as Record<string, string | null>)
                }
                className={cn(
                  "rounded-sm px-2 py-1.5 text-left text-sm text-[#999] outline-none cursor-pointer transition-colors hover:bg-[#1d1d1d] hover:text-white",
                  (params.status === option.value ||
                    (!params.status && option.value === "")) &&
                    "bg-[#1d1d1d] text-white font-medium",
                )}
              >
                {option.label}
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}
