import { useMemo } from "react";
import type { InboxInvoiceItem } from "@/components/inbox/inbox-item";
import { parseVendorName, resolveItemAmount, statusLabel } from "@/lib/inbox-utils";

export interface FolderGroup {
  key: string;
  label: string;
  count: number;
  totalAmount: number;
  currency: string | null;
  items: InboxInvoiceItem[];
}

function groupItems(
  items: InboxInvoiceItem[],
  keyFn: (item: InboxInvoiceItem) => string,
  labelFn: (key: string, items: InboxInvoiceItem[]) => string,
): FolderGroup[] {
  const map = new Map<string, { items: InboxInvoiceItem[]; total: number; currency: string | null }>();

  for (const item of items) {
    const key = keyFn(item);
    let group = map.get(key);
    if (!group) {
      group = { items: [], total: 0, currency: null };
      map.set(key, group);
    }
    group.items.push(item);
    const amount = resolveItemAmount(item);
    if (amount != null) group.total += amount;
    if (!group.currency) group.currency = item.currency ?? item.ingestion?.currency ?? null;
  }

  return Array.from(map.entries()).map(([key, group]) => ({
    key,
    label: labelFn(key, group.items),
    count: group.items.length,
    totalAmount: group.total,
    currency: group.currency,
    items: group.items,
  }));
}

function formatMonthKey(dateStr: string): string {
  const d = new Date(dateStr);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function formatMonthLabel(key: string): string {
  const [year, month] = key.split("-");
  const date = new Date(Number(year), Number(month) - 1);
  return date.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

export function useInboxGrouping(
  allItems: InboxInvoiceItem[],
  groupBy: string | null,
): FolderGroup[] {
  return useMemo(() => {
    if (!groupBy || groupBy === "none") return [];

    switch (groupBy) {
      case "vendor":
        return groupItems(
          allItems,
          (item) => parseVendorName(item),
          (key) => key,
        ).sort((a, b) => a.label.localeCompare(b.label));

      case "date":
        return groupItems(
          allItems,
          (item) => formatMonthKey(item.invoice_date ?? item.ingestion?.created_at ?? item.created_at),
          (key) => formatMonthLabel(key),
        ).sort((a, b) => b.key.localeCompare(a.key));

      case "status":
        return groupItems(
          allItems,
          (item) => item.status,
          (key) => statusLabel(key),
        );

      case "sender":
        return groupItems(
          allItems,
          (item) => item.ingestion?.from_email ?? "unknown",
          (key, items) => {
            const display = items[0]?.ingestion?.display_name;
            if (display) return display;
            if (key.includes("@")) return key.split("@")[0] ?? key;
            return key;
          },
        ).sort((a, b) => a.label.localeCompare(b.label));

      default:
        return [];
    }
  }, [allItems, groupBy]);
}
