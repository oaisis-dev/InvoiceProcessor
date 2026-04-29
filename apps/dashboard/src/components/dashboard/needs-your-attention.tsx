import Link from "next/link";
import { TriangleAlert, FileQuestion, FileSearch, FileCheck, ArrowRight, InboxIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Invoice } from "@/types/database";
import { formatRelativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";

type AttentionType = "review" | "unmapped" | "flagged" | "ready_to_export";

type AttentionItem = {
  id: string;
  type: AttentionType;
  title: string;
  subtitle: string;
  meta: string;
  href: string;
};

const TYPE_META: Record<
  AttentionType,
  {
    label: string;
    icon: LucideIcon;
    accentClass: string;
    ctaLabel: string;
  }
> = {
  review: {
    label: "Review queue",
    icon: FileSearch,
    accentClass: "text-primary bg-primary/10 border-primary/20",
    ctaLabel: "Review",
  },
  unmapped: {
    label: "Unmapped fields",
    icon: FileQuestion,
    accentClass: "text-primary bg-primary/10 border-primary/20",
    ctaLabel: "Map now",
  },
  flagged: {
    label: "Flagged",
    icon: TriangleAlert,
    accentClass: "text-primary bg-primary/10 border-primary/20",
    ctaLabel: "Resolve",
  },
  ready_to_export: {
    label: "Ready to export",
    icon: FileCheck,
    accentClass: "text-primary bg-primary/10 border-primary/20",
    ctaLabel: "Export",
  },
};

function buildAttentionItems(
  invoices: Invoice[],
  unmappedCount: number,
): AttentionItem[] {
  const items: AttentionItem[] = [];

  // Flagged (duplicates + validation failures) — highest priority
  for (const inv of invoices) {
    const isDuplicate =
      inv.duplicate_status === "suspected" ||
      inv.duplicate_status === "confirmed_duplicate";
    const isFlagged = isDuplicate || inv.has_total_mismatch || inv.status === "failed";
    if (!isFlagged) continue;
    const reason = isDuplicate
      ? "Suspected duplicate"
      : inv.has_total_mismatch
        ? "Total mismatch"
        : "Processing failed";
    items.push({
      id: `flagged-${inv.id}`,
      type: "flagged",
      title: inv.vendor_name ?? inv.original_filename,
      subtitle: reason,
      meta: formatRelativeTime(inv.uploaded_at),
      href: `/invoices/review?id=${inv.id}`,
    });
  }

  // Unmapped fields — one row summarizing (cheap, mapping page is where you work)
  if (unmappedCount > 0) {
    items.push({
      id: "unmapped-summary",
      type: "unmapped",
      title: `${unmappedCount} ${unmappedCount === 1 ? "field needs" : "fields need"} mapping`,
      subtitle: "Extracted fields haven't been mapped to your template categories",
      meta: "Mapping review",
      href: "/settings/data-model/mappings",
    });
  }

  // Review queue
  for (const inv of invoices) {
    if (inv.status !== "ready_for_review") continue;
    items.push({
      id: `review-${inv.id}`,
      type: "review",
      title: inv.vendor_name ?? inv.original_filename,
      subtitle: inv.invoice_number
        ? `Invoice #${inv.invoice_number}`
        : "Ready for review",
      meta: formatRelativeTime(inv.uploaded_at),
      href: `/invoices/review?id=${inv.id}`,
    });
  }

  // Approved and ready to export
  for (const inv of invoices) {
    if (inv.status !== "approved") continue;
    const isAutoApproved = inv.approved_by === "system-auto";
    items.push({
      id: `export-${inv.id}`,
      type: "ready_to_export",
      title: inv.vendor_name ?? inv.original_filename,
      subtitle: isAutoApproved
        ? "Auto-approved — ready to export"
        : `Invoice #${inv.invoice_number ?? ""}`,
      meta: formatRelativeTime(inv.approved_at ?? inv.uploaded_at),
      href: `/invoices?tab=drafts`,
    });
  }

  return items;
}

interface NeedsYourAttentionProps {
  invoices: Invoice[];
  unmappedCount?: number;
  maxRows?: number;
  compact?: boolean;
}

export function NeedsYourAttention({
  invoices,
  unmappedCount = 0,
  maxRows = 4,
  compact = false,
}: NeedsYourAttentionProps) {
  const items = buildAttentionItems(invoices, unmappedCount).slice(0, maxRows);

  return (
    <section
      aria-labelledby="needs-attention-heading"
      className="flex h-full flex-col rounded-xl border border-border bg-card shadow-sm"
    >
      <header className="flex items-end justify-between gap-4 border-b border-border px-5 py-4">
        <div>
          <h2
            id="needs-attention-heading"
            className={cn(
              "font-semibold text-foreground",
              compact ? "text-[15px]" : "text-lg",
            )}
          >
            Needs your attention
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {items.length === 0
              ? "You're all caught up."
              : `${items.length} ${items.length === 1 ? "item" : "items"} waiting for you`}
          </p>
        </div>
        {items.length > 0 && (
          <Link
            href="/invoices?status=ready_for_review"
            className="shrink-0 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            View all
            <ArrowRight className="size-3" strokeWidth={2.75} aria-hidden="true" />
          </Link>
        )}
      </header>

      {items.length === 0 ? (
        <EmptyState />
      ) : (
        <ul className="flex flex-1 flex-col divide-y divide-border">
          {items.map((item, i) => (
            <AttentionRow key={item.id} item={item} compact={compact} isLast={i === items.length - 1} />
          ))}
        </ul>
      )}
    </section>
  );
}

function AttentionRow({ item, compact, isLast }: { item: AttentionItem; compact?: boolean; isLast?: boolean }) {
  const meta = TYPE_META[item.type];
  const Icon = meta.icon;

  return (
    <li className={isLast ? "flex-1" : undefined}>
      <Link
        href={item.href}
        className={cn(
          "group flex items-center gap-3 hover:bg-muted/40 transition-colors",
          compact ? "px-5 py-3" : "px-5 py-3.5",
        )}
      >
        <div
          className={cn(
            "flex shrink-0 items-center justify-center rounded-lg border",
            compact ? "size-8" : "size-9",
            meta.accentClass,
          )}
        >
          <Icon className={compact ? "size-3.5" : "size-4"} strokeWidth={2.75} aria-hidden="true" />
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-baseline gap-2">
            <span className="truncate text-[13px] font-medium text-foreground">
              {item.title}
            </span>
          </div>
          <span className="truncate text-xs text-muted-foreground">
            {item.subtitle}
          </span>
        </div>

        <div
          className={cn(
            "shrink-0 inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground",
            "transition-all group-hover:border-foreground/30 group-hover:bg-foreground group-hover:text-background",
          )}
        >
          {meta.ctaLabel}
          <ArrowRight className="size-3" strokeWidth={2.75} aria-hidden="true" />
        </div>
      </Link>
    </li>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-muted">
        <InboxIcon className="size-5 text-muted-foreground" strokeWidth={2.75} aria-hidden="true" />
      </div>
      <p className="text-sm font-medium text-foreground">All clear</p>
      <p className="mt-1 text-sm text-muted-foreground">
        No invoices need your review right now.
      </p>
    </div>
  );
}
