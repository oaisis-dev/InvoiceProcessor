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

const groupByOptions = [
  { id: "vendor", name: "Vendor" },
  { id: "date", name: "Date" },
  { id: "status", name: "Status" },
  { id: "sender", name: "Email Sender" },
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

  const isFoldersTab = filterParams.tab === "folders";

  return (
    <div className="relative w-[280px]">
      <Search className="absolute pointer-events-none left-3 top-[11px] size-4 text-muted-foreground/50" />
      <Input
        ref={inputRef}
        placeholder="Search"
        className={cn("pl-9 w-full", filterParams.q ? "pr-16" : "pr-9")}
        value={filterParams.q ?? ""}
        onChange={handleSearch}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
      />
      <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
        <button
          type="button"
          onClick={() => {
            setParams({ q: null });
            inputRef.current?.focus();
          }}
          className={cn(
            "flex items-center justify-center size-6 rounded text-muted-foreground/50 hover:text-foreground",
            !filterParams.q && "invisible"
          )}
          tabIndex={filterParams.q ? 0 : -1}
        >
          <X className="size-3.5" />
        </button>
        {isFoldersTab && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={cn(
                  "flex items-center justify-center size-6 rounded text-muted-foreground/50 transition-colors hover:text-foreground",
                  hasFilter && "text-foreground",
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
              sideOffset={8}
              side="bottom"
            >
              <DropdownMenuGroup>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <svg width="15" height="15" viewBox="0 0 15 15" fill="none" xmlns="http://www.w3.org/2000/svg" className="size-4">
                      <path d="M2 3h4l1.5 2H13v7H2V3z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
                    </svg>
                    Group by
                  </DropdownMenuSubTrigger>
                  <DropdownMenuPortal>
                    <DropdownMenuSubContent
                      sideOffset={14}
                      alignOffset={-4}
                      className="p-0"
                    >
                      <DropdownMenuRadioGroup
                        value={filterParams.groupBy ?? "vendor"}
                        onValueChange={(value) =>
                          setParams({ groupBy: value, folder: null } as Record<string, string | null>)
                        }
                      >
                        {groupByOptions.map(({ id, name }) => (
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
        )}
      </div>
    </div>
  );
}
