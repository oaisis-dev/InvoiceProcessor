"use client";

import { Search, X } from "lucide-react";
import { useRef } from "react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useInboxFilterParams } from "@/hooks/use-inbox-filter-params";
import { useHotkeys } from "react-hotkeys-hook";

const statusFilters = [
  { id: "all", name: "All" },
  { id: "completed", name: "Matched" },
  { id: "pending", name: "Pending" },
  { id: "processing", name: "Suggested Match" },
  { id: "failed", name: "Unmatched" },
];

export function InboxSearch() {
  const inputRef = useRef<HTMLInputElement>(null);
  const { params: filterParams, setParams, hasFilter } = useInboxFilterParams();

  useHotkeys("esc", () => setParams({ q: null }), {
    enableOnFormTags: true,
    enabled: Boolean(filterParams.q),
  });

  const handleSearch = (evt: React.ChangeEvent<HTMLInputElement>) => {
    const value = evt.target.value;
    if (value) {
      setParams({ q: value });
    } else {
      setParams({ q: null });
    }
  };

  return (
    <div className="flex items-center gap-1.5">
      <div className="relative w-[280px]">
        <Search className="absolute pointer-events-none left-3 top-[11px] size-4 text-muted-foreground/50" />
        <Input
          ref={inputRef}
          placeholder="Search"
          className="pl-9 w-full pr-9"
          value={filterParams.q ?? ""}
          onChange={handleSearch}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
        {filterParams.q && (
          <button
            type="button"
            onClick={() => {
              setParams({ q: null });
              inputRef.current?.focus();
            }}
            className="absolute right-3 top-[10px] text-muted-foreground/50 hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={cn(
              "flex size-9 items-center justify-center rounded-lg border border-border/50 bg-background text-muted-foreground/50 transition-colors hover:text-foreground hover:border-border",
              hasFilter && "text-foreground border-border",
            )}
          >
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M2 4h12M4 8h8M6.5 12h3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className="w-[280px]"
          align="end"
          sideOffset={4}
          side="bottom"
        >
          <DropdownMenuGroup>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <svg width="15" height="15" viewBox="0 0 15 15" fill="none" xmlns="http://www.w3.org/2000/svg" className="size-4">
                  <circle cx="7.5" cy="7.5" r="6" stroke="currentColor" strokeWidth="1.2" />
                  <path d="M7.5 4.5v3h3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                </svg>
                Status
              </DropdownMenuSubTrigger>
              <DropdownMenuPortal>
                <DropdownMenuSubContent
                  sideOffset={14}
                  alignOffset={-4}
                  className="p-0"
                >
                  <DropdownMenuRadioGroup
                    value={filterParams.status ?? "all"}
                    onValueChange={(value) =>
                      setParams({
                        status: value === "all" ? null : value,
                      } as Record<string, string | null>)
                    }
                  >
                    {statusFilters.map(({ id, name }) => (
                      <DropdownMenuRadioItem key={id} value={id}>
                        {name}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuPortal>
            </DropdownMenuSub>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
