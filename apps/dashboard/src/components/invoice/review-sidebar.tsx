"use client";

import { useState, useMemo, useEffect } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight, Search, Trash2 } from "lucide-react";
import type { Invoice } from "@/types/database";
import { formatCurrency, formatDate, getInvoiceCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface ReviewSidebarProps {
  invoices: Invoice[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onDelete?: (id: string) => void;
}

// ---------------------------------------------------------------------------
// Grouping logic — mirrors matchesChipFilter("missing_info") from invoices page
// ---------------------------------------------------------------------------

function isMissingInfo(invoice: Invoice): boolean {
  return (
    !invoice.vendor_name ||
    !invoice.invoice_number ||
    invoice.has_total_mismatch ||
    invoice.is_non_invoice
  );
}

// ---------------------------------------------------------------------------
// Vendor avatar — first letter with a deterministic color
// ---------------------------------------------------------------------------

const AVATAR_COLORS = [
  "bg-red-500/15 text-red-700 dark:text-red-400",
  "bg-orange-500/15 text-orange-700 dark:text-orange-400",
  "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  "bg-teal-500/15 text-teal-700 dark:text-teal-400",
  "bg-cyan-500/15 text-cyan-700 dark:text-cyan-400",
  "bg-blue-500/15 text-blue-700 dark:text-blue-400",
  "bg-violet-500/15 text-violet-700 dark:text-violet-400",
  "bg-purple-500/15 text-purple-700 dark:text-purple-400",
  "bg-pink-500/15 text-pink-700 dark:text-pink-400",
];

function hashCode(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

function VendorCircle({ name }: { name: string | null }) {
  const letter = name ? name.charAt(0).toUpperCase() : "?";
  const colorClass = name
    ? AVATAR_COLORS[hashCode(name) % AVATAR_COLORS.length]
    : "bg-muted text-muted-foreground";

  return (
    <div
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
        colorClass,
      )}
    >
      {letter}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Collapsible group
// ---------------------------------------------------------------------------

function SidebarGroup({
  label,
  count,
  defaultOpen = true,
  children,
}: {
  label: string;
  count: number;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-1.5 px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
      >
        {open ? (
          <ChevronDown className="size-3.5 shrink-0" />
        ) : (
          <ChevronRight className="size-3.5 shrink-0" />
        )}
        <span className="truncate">{label}</span>
        <span className="ml-auto tabular-nums">{count}</span>
      </button>

      {open && <div className="flex flex-col gap-px">{children}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Single invoice item
// ---------------------------------------------------------------------------

function InvoiceItem({
  invoice,
  isSelected,
  onSelect,
  onContextMenu,
}: {
  invoice: Invoice;
  isSelected: boolean;
  onSelect: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
}) {
  const currency = getInvoiceCurrency(invoice);

  return (
    <button
      type="button"
      onClick={onSelect}
      onContextMenu={onContextMenu}
      className={cn(
        "flex w-full items-center gap-3 px-3 py-2 text-left transition-colors cursor-pointer",
        isSelected
          ? "bg-primary/20 backdrop-blur-md text-foreground"
          : "hover:bg-accent/50",
      )}
    >
      <VendorCircle name={invoice.vendor_name} />

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">
          {invoice.vendor_name || "Unknown vendor"}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {formatCurrency(invoice.total_amount, currency)}
          {" \u00b7 "}
          {formatDate(invoice.invoice_date)}
        </p>
      </div>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Context menu (lightweight, portal-based)
// ---------------------------------------------------------------------------

function ContextMenu({
  x,
  y,
  onDelete,
  onClose,
}: {
  x: number;
  y: number;
  onDelete: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const handler = () => onClose();
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    // Use a slight delay so the opening click doesn't immediately close it
    const t = setTimeout(() => {
      window.addEventListener("click", handler);
      window.addEventListener("contextmenu", handler);
      window.addEventListener("keydown", escape);
    }, 0);
    return () => {
      clearTimeout(t);
      window.removeEventListener("click", handler);
      window.removeEventListener("contextmenu", handler);
      window.removeEventListener("keydown", escape);
    };
  }, [onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      role="menu"
      className="fixed z-50 min-w-[160px] rounded-lg border border-[var(--sidebar-border)] bg-popover text-popover-foreground shadow-lg p-1"
      style={{ top: y, left: x }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <button
        type="button"
        onClick={() => {
          onDelete();
          onClose();
        }}
        className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-sm text-destructive hover:bg-destructive/10 cursor-pointer"
      >
        <Trash2 className="size-3.5" />
        Delete
      </button>
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------------------
// ReviewSidebar
// ---------------------------------------------------------------------------

export function ReviewSidebar({
  invoices,
  selectedId,
  onSelect,
  onDelete,
}: ReviewSidebarProps) {
  const [search, setSearch] = useState("");
  const [contextMenu, setContextMenu] = useState<{ id: string; x: number; y: number } | null>(null);

  const handleContextMenu = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    setContextMenu({ id, x: e.clientX, y: e.clientY });
  };

  // Filter by search term (vendor name or invoice number)
  const filtered = useMemo(() => {
    if (!search.trim()) return invoices;
    const q = search.toLowerCase().trim();
    return invoices.filter(
      (inv) =>
        inv.vendor_name?.toLowerCase().includes(q) ||
        inv.invoice_number?.toLowerCase().includes(q),
    );
  }, [invoices, search]);

  // Split into three groups: still-needs-attention rows surface above the
  // Approved bucket so reviewers see actionable work first. The status
  // check runs before the missing-info heuristic because an approved
  // invoice with a missing field is no longer in the review queue.
  const { missingInfo, readyForReview, approved } = useMemo(() => {
    const missing: Invoice[] = [];
    const ready: Invoice[] = [];
    const done: Invoice[] = [];

    for (const inv of filtered) {
      if (inv.status === "approved") {
        done.push(inv);
      } else if (isMissingInfo(inv)) {
        missing.push(inv);
      } else {
        ready.push(inv);
      }
    }

    return { missingInfo: missing, readyForReview: ready, approved: done };
  }, [filtered]);

  return (
    <div className="flex h-full flex-col border-r border-border">
      {/* Search */}
      <div className="shrink-0 p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search invoices..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8 h-8 text-sm"
          />
        </div>
      </div>

      {/* Invoice groups */}
      <ScrollArea className="flex-1">
        <div className="flex flex-col gap-1 pb-3">
          {missingInfo.length > 0 && (
            <SidebarGroup label="Missing info" count={missingInfo.length}>
              {missingInfo.map((inv) => (
                <InvoiceItem
                  key={inv.id}
                  invoice={inv}
                  isSelected={inv.id === selectedId}
                  onSelect={() => onSelect(inv.id)}
                  onContextMenu={handleContextMenu(inv.id)}
                />
              ))}
            </SidebarGroup>
          )}

          {readyForReview.length > 0 && (
            <SidebarGroup label="Ready for review" count={readyForReview.length}>
              {readyForReview.map((inv) => (
                <InvoiceItem
                  key={inv.id}
                  invoice={inv}
                  isSelected={inv.id === selectedId}
                  onSelect={() => onSelect(inv.id)}
                  onContextMenu={handleContextMenu(inv.id)}
                />
              ))}
            </SidebarGroup>
          )}

          {approved.length > 0 && (
            <SidebarGroup
              label="Approved"
              count={approved.length}
              defaultOpen={false}
            >
              {approved.map((inv) => (
                <InvoiceItem
                  key={inv.id}
                  invoice={inv}
                  isSelected={inv.id === selectedId}
                  onSelect={() => onSelect(inv.id)}
                  onContextMenu={handleContextMenu(inv.id)}
                />
              ))}
            </SidebarGroup>
          )}

          {filtered.length === 0 && (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">
              No invoices found.
            </p>
          )}
        </div>
      </ScrollArea>

      {contextMenu && onDelete && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          onDelete={() => onDelete(contextMenu.id)}
        />
      )}
    </div>
  );
}
