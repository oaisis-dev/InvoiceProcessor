"use client";

import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Bell,
  CornerDownLeft,
  FileSearch,
  FileText,
  Inbox,
  Plus,
  Settings,
  Upload,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useUploadModal } from "@/components/upload/upload-modal-context";

type InvoiceHit = {
  id: string;
  invoice_number: string | null;
  vendor_name: string | null;
  status: string;
  original_filename: string;
  invoice_date: string | null;
  total_amount: number | null;
};

type Shortcut = {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Path to navigate to. Set to null when the action is non-navigation (e.g. opens a modal). */
  path: string | null;
  /** Optional override fired instead of `navigate(path)` — used for modal triggers. */
  action?: () => void;
  keywords?: string[];
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function SearchFooter() {
  return (
    <div className="flex px-3 h-[40px] w-full border border-border border-t-0 items-center bg-background backdrop-filter backdrop-blur-lg dark:bg-[#0C0C0C]/[0.99]">
      <div className="ml-auto flex space-x-2">
        <div className="size-6 select-none items-center border bg-accent flex justify-center">
          <ArrowUp className="size-3 dark:text-[#666666] text-black" />
        </div>
        <div className="size-6 select-none items-center border bg-accent flex justify-center">
          <ArrowDown className="size-3 dark:text-[#666666] text-black" />
        </div>
        <div className="size-6 select-none items-center border bg-accent flex justify-center">
          <CornerDownLeft className="size-3 dark:text-[#666666] text-black" />
        </div>
      </div>
    </div>
  );
}

export function GlobalSearch({ open, onOpenChange }: Props) {
  const router = useRouter();
  const { open: openUploadModal } = useUploadModal();
  const [query, setQuery] = useState("");
  const [invoices, setInvoices] = useState<InvoiceHit[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setInvoices([]);
      setIsLoading(false);
      setIsFetching(false);
      abortRef.current?.abort();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);

    const trimmed = query.trim();
    if (trimmed.length === 0) {
      setInvoices([]);
      setIsLoading(false);
      setIsFetching(false);
      return;
    }

    setIsFetching(true);
    debounceRef.current = setTimeout(async () => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setIsLoading(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error("Search request failed");
        const json = (await res.json()) as { invoices?: InvoiceHit[] };
        setInvoices(json.invoices ?? []);
      } catch (err) {
        if ((err as { name?: string })?.name !== "AbortError") {
          setInvoices([]);
        }
      } finally {
        setIsLoading(false);
        setIsFetching(false);
      }
    }, 200);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query, open]);

  const navigate = (path: string) => {
    onOpenChange(false);
    router.push(path);
  };

  const runShortcut = (s: Shortcut) => {
    onOpenChange(false);
    if (s.action) {
      s.action();
      return;
    }
    if (s.path) router.push(s.path);
  };

  const shortcuts = useMemo<Shortcut[]>(
    () => [
      {
        id: "sc-upload",
        label: "Upload invoice",
        icon: Upload,
        path: null,
        action: openUploadModal,
        keywords: ["new", "create", "add", "pdf"],
      },
      { id: "sc-view-invoices", label: "View all invoices", icon: FileText, path: "/invoices" },
      {
        id: "sc-view-history",
        label: "View history",
        icon: FileSearch,
        path: "/history",
        keywords: ["approved", "exported"],
      },
      {
        id: "sc-view-inbox",
        label: "View email inbox",
        icon: Inbox,
        path: "/email-inbox",
        keywords: ["email", "ingestions"],
      },
      {
        id: "sc-view-notifications",
        label: "View notifications",
        icon: Bell,
        path: "/notifications",
        keywords: ["alerts"],
      },
      { id: "sc-settings", label: "Open settings", icon: Settings, path: "/settings" },
      {
        id: "sc-create-invoice",
        label: "Create new invoice",
        icon: Plus,
        path: null,
        action: openUploadModal,
        keywords: ["new", "add"],
      },
    ],
    [openUploadModal],
  );

  const trimmedQuery = query.trim();
  const filteredShortcuts = trimmedQuery
    ? shortcuts.filter((s) => {
        const haystack = [s.label, ...(s.keywords ?? [])].join(" ").toLowerCase();
        return haystack.includes(trimmedQuery.toLowerCase());
      })
    : shortcuts;

  const hasResults = invoices.length > 0 || filteredShortcuts.length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="overflow-hidden !p-0 max-w-full w-full md:max-w-[740px] m-0 select-text !bg-transparent !border-0 !shadow-none !rounded-none flex flex-col !duration-0"
      >
        <DialogTitle className="sr-only">Search</DialogTitle>
        <Command
          shouldFilter={false}
          className="search-container overflow-hidden p-0 relative w-full bg-background backdrop-filter backdrop-blur-lg dark:bg-[#0C0C0C]/[0.99] h-auto border border-border rounded-none [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
        >
          <div className="border-b border-border relative">
            <CommandInput
              value={query}
              onValueChange={setQuery}
              placeholder="Type a command or search..."
              className="px-4 h-[55px] py-0"
            />
            {isFetching && (
              <div className="absolute bottom-0 h-[2px] w-full overflow-hidden">
                <div className="absolute top-[1px] h-full w-40 animate-pulse bg-gradient-to-r dark:from-gray-800 dark:via-white dark:via-80% dark:to-gray-800 from-gray-200 via-black via-80% to-gray-200" />
              </div>
            )}
          </div>

          <div className="px-2 global-search-list">
            <CommandList className="scrollbar-hide max-h-[438px]">
              {!isLoading && trimmedQuery && !hasResults && (
                <CommandEmpty>
                  No results found for &ldquo;{trimmedQuery}&rdquo;.
                </CommandEmpty>
              )}

              {invoices.length > 0 && (
                <CommandGroup heading="Invoices">
                  {invoices.map((inv) => {
                    const title =
                      inv.invoice_number ||
                      inv.vendor_name ||
                      inv.original_filename ||
                      "Untitled invoice";
                    const subtitle =
                      inv.invoice_number && inv.vendor_name
                        ? inv.vendor_name
                        : inv.original_filename;
                    return (
                      <CommandItem
                        key={inv.id}
                        value={`invoice-${inv.id}`}
                        onSelect={() => navigate(`/invoices/review?id=${inv.id}`)}
                        className="text-sm flex items-center gap-2 py-2 group/item"
                      >
                        <FileText className="size-4 dark:text-[#666] text-primary" aria-hidden="true" />
                        <span className="flex-grow truncate">{title}</span>
                        {subtitle && subtitle !== title && (
                          <span className="truncate text-xs text-muted-foreground">
                            {subtitle}
                          </span>
                        )}
                        <ArrowUpRight
                          className="invisible size-4 dark:text-[#666] text-primary group-aria-selected/item:visible"
                          aria-hidden="true"
                        />
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              )}

              {filteredShortcuts.length > 0 && (
                <CommandGroup heading="Shortcuts">
                  {filteredShortcuts.map((s) => {
                    const Icon = s.icon;
                    return (
                      <CommandItem
                        key={s.id}
                        value={s.id}
                        onSelect={() => runShortcut(s)}
                        className="text-sm flex items-center gap-2 py-2 group/item"
                      >
                        <Icon className="size-4 dark:text-[#666] text-primary" aria-hidden="true" />
                        <span className="flex-grow">{s.label}</span>
                        <ArrowUpRight
                          className="invisible size-4 dark:text-[#666] text-primary group-aria-selected/item:visible"
                          aria-hidden="true"
                        />
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              )}
            </CommandList>
          </div>
        </Command>
        <SearchFooter />
      </DialogContent>
    </Dialog>
  );
}
