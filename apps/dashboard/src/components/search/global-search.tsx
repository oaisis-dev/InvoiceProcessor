"use client";

import { FileText, Upload, Bell, Settings, Inbox, FileSearch, Plus, ArrowUpRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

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
  path: string;
  keywords?: string[];
};

const SHORTCUTS: Shortcut[] = [
  { id: "sc-upload", label: "Upload invoice", icon: Upload, path: "/upload", keywords: ["new", "create", "add", "pdf"] },
  { id: "sc-view-invoices", label: "View all invoices", icon: FileText, path: "/invoices" },
  { id: "sc-view-history", label: "View history", icon: FileSearch, path: "/history", keywords: ["approved", "exported"] },
  { id: "sc-view-inbox", label: "View email inbox", icon: Inbox, path: "/email-inbox", keywords: ["email", "ingestions"] },
  { id: "sc-view-notifications", label: "View notifications", icon: Bell, path: "/notifications", keywords: ["alerts"] },
  { id: "sc-settings", label: "Open settings", icon: Settings, path: "/settings" },
  { id: "sc-create-invoice", label: "Create new invoice", icon: Plus, path: "/upload", keywords: ["new", "add"] },
];

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function GlobalSearch({ open, onOpenChange }: Props) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [invoices, setInvoices] = useState<InvoiceHit[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Reset on close
  useEffect(() => {
    if (!open) {
      setQuery("");
      setInvoices([]);
      setIsLoading(false);
      abortRef.current?.abort();
    }
  }, [open]);

  // Debounced fetch
  useEffect(() => {
    if (!open) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);

    const trimmed = query.trim();
    if (trimmed.length === 0) {
      setInvoices([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    debounceRef.current = setTimeout(async () => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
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

  const trimmedQuery = query.trim();
  const filteredShortcuts = trimmedQuery
    ? SHORTCUTS.filter((s) => {
        const haystack = [s.label, ...(s.keywords ?? [])].join(" ").toLowerCase();
        return haystack.includes(trimmedQuery.toLowerCase());
      })
    : SHORTCUTS;

  const hasResults = invoices.length > 0 || filteredShortcuts.length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="overflow-hidden p-0 max-w-[640px] rounded-xl"
      >
        <DialogTitle className="sr-only">Search</DialogTitle>
        <Command
          shouldFilter={false}
          className="bg-transparent [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-[var(--text-secondary)]"
        >
          <div className="relative border-b border-[var(--dashboard-hairline)]/50">
            <CommandInput
              value={query}
              onValueChange={setQuery}
              placeholder="Type a command or search..."
              className="h-[55px] px-4 py-0 text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]"
            />
            {isLoading && (
              <div className="absolute bottom-0 left-0 h-[2px] w-full overflow-hidden">
                <div className="h-full w-24 animate-pulse bg-[var(--text-secondary)]/40" />
              </div>
            )}
          </div>

          <CommandList className="max-h-[420px] px-2 py-2">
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
                      onSelect={() => navigate(`/invoices/${inv.id}`)}
                      className="group/item flex items-center gap-2 py-2"
                    >
                      <FileText className="size-4 text-[var(--text-secondary)]" aria-hidden="true" />
                      <span className="flex-grow truncate text-[var(--text-primary)]">{title}</span>
                      {subtitle && subtitle !== title && (
                        <span className="truncate text-xs text-[var(--text-secondary)]">
                          {subtitle}
                        </span>
                      )}
                      <ArrowUpRight
                        className="invisible size-4 text-[var(--text-secondary)] group-aria-selected/item:visible"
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
                      onSelect={() => navigate(s.path)}
                      className="group/item flex items-center gap-2 py-2"
                    >
                      <Icon className="size-4 text-[var(--text-secondary)]" aria-hidden="true" />
                      <span className="flex-grow text-[var(--text-primary)]">{s.label}</span>
                      <ArrowUpRight
                        className="invisible size-4 text-[var(--text-secondary)] group-aria-selected/item:visible"
                        aria-hidden="true"
                      />
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
