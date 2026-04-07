"use client";

import { ArrowDownAZ, ArrowUpAZ, Calendar, Check } from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useInboxParams } from "@/hooks/use-inbox-params";
import { cn } from "@/lib/utils";

type SortOption = {
  label: string;
  sort: string;
  order: string;
  icon: React.ElementType;
};

const SORT_OPTIONS: SortOption[] = [
  { label: "Most recent", sort: "date", order: "asc", icon: Calendar },
  { label: "Oldest first", sort: "date", order: "desc", icon: Calendar },
  { label: "A \u2192 Z", sort: "alphabetical", order: "asc", icon: ArrowDownAZ },
  { label: "Z \u2192 A", sort: "alphabetical", order: "desc", icon: ArrowUpAZ },
  { label: "Document date (newest)", sort: "document_date", order: "desc", icon: Calendar },
  { label: "Document date (oldest)", sort: "document_date", order: "asc", icon: Calendar },
];

export function InboxOrdering() {
  const { params, setParams } = useInboxParams();
  const currentSort = params.sort ?? "date";
  const currentOrder = params.order ?? "asc";

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="flex h-9 w-9 items-center justify-center rounded-sm border border-[#2a2a2a] bg-transparent text-[#888] transition-colors hover:bg-[#1a1a1a] hover:text-white"
        >
          <svg width="16" height="16" viewBox="0 0 15 15" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M1 3h13M3 7.5h9M5.5 12h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-50 min-w-[180px] rounded-sm border border-[#2a2a2a] bg-[#141414] p-1 shadow-xl"
        >
          {SORT_OPTIONS.map((option) => {
            const isActive =
              currentSort === option.sort && currentOrder === option.order;
            const Icon = option.icon;
            return (
              <DropdownMenu.Item
                key={`${option.sort}-${option.order}`}
                onSelect={() =>
                  setParams({
                    sort: option.sort as "date" | "alphabetical" | "document_date",
                    order: option.order as "asc" | "desc",
                  })
                }
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-[#999] outline-none hover:bg-[#1d1d1d] hover:text-white",
                  isActive && "text-white font-medium",
                )}
              >
                <Icon className="size-3.5 text-[#666]" />
                <span className="flex-1">{option.label}</span>
                {isActive && <Check className="size-3.5" />}
              </DropdownMenu.Item>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
