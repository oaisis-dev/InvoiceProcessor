import { cache } from "react";
import { auth } from "@clerk/nextjs/server";
import { createAdminClient } from "@/lib/supabase/admin";

export interface ExcelFileEntry {
  id: string;
  filename: string;
  invoice_count: number;
  total_amount: number | null;
  file_size: number | null;
  created_at: string;
  invoice_ids: string[];
}

export interface InvoiceDetail {
  id: string;
  vendor_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  total_amount: number | null;
  status: string;
  original_filename: string;
}

export interface ExcelFilesData {
  entries: ExcelFileEntry[];
  invoiceMap: Record<string, InvoiceDetail>;
}

export const getExcelFilesData = cache(async (): Promise<ExcelFilesData> => {
  const empty: ExcelFilesData = { entries: [], invoiceMap: {} };

  try {
    const { userId } = await auth();
    if (!userId) return empty;

    const supabase = createAdminClient();

    const { data: user } = await supabase
      .from("users")
      .select("org_id")
      .or(
        `external_id.eq.${userId},clerk_dev_id.eq.${userId},clerk_prod_id.eq.${userId}`,
      )
      .maybeSingle();

    if (!user?.org_id) return empty;
    const orgId = user.org_id as string;

    // Fetch exports + legacy exported invoices in parallel
    const [exportsResult, invoicesResult] = await Promise.all([
      supabase
        .from("excel_exports")
        .select(
          "id, filename, invoice_count, total_amount, file_size, created_at, invoice_ids",
        )
        .eq("org_id", orgId)
        .order("created_at", { ascending: false })
        .limit(200),
      supabase
        .from("invoices")
        .select("id, vendor_name, invoice_number, total_amount, exported_at")
        .eq("org_id", orgId)
        .not("exported_at", "is", null)
        .order("exported_at", { ascending: false })
        .limit(500),
    ]);

    const entries: ExcelFileEntry[] = [];
    const seenInvoiceIds = new Set<string>();

    if (!exportsResult.error && exportsResult.data) {
      for (const row of exportsResult.data) {
        const entry = row as ExcelFileEntry;
        entries.push(entry);
        for (const id of entry.invoice_ids ?? []) {
          seenInvoiceIds.add(id);
        }
      }
    }

    const invoices = invoicesResult.data as Array<{
      id: string;
      total_amount: number | null;
      exported_at: string | null;
    }> | null;

    if (invoices && invoices.length > 0) {
      const remaining = invoices.filter((inv) => !seenInvoiceIds.has(inv.id));
      if (remaining.length > 0) {
        const groups = new Map<string, typeof remaining>();
        for (const inv of remaining) {
          const key = inv.exported_at ?? "unknown";
          const group = groups.get(key) ?? [];
          group.push(inv);
          groups.set(key, group);
        }
        for (const [timestamp, invs] of groups) {
          const date =
            timestamp !== "unknown"
              ? new Date(timestamp).toISOString().slice(0, 10)
              : "unknown";
          entries.push({
            id: `legacy-${timestamp}`,
            filename: `invoices-${date}.xlsx`,
            invoice_count: invs.length,
            total_amount: invs.reduce((s, i) => s + (i.total_amount ?? 0), 0),
            file_size: null,
            created_at: timestamp,
            invoice_ids: invs.map((i) => i.id),
          });
        }
      }
    }

    entries.sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );

    // Prefetch invoice details
    const allInvoiceIds = [...new Set(entries.flatMap((e) => e.invoice_ids))];
    const invoiceMap: Record<string, InvoiceDetail> = {};

    if (allInvoiceIds.length > 0) {
      const { data: details } = await supabase
        .from("invoices")
        .select(
          "id, vendor_name, invoice_number, invoice_date, total_amount, status, original_filename",
        )
        .eq("org_id", orgId)
        .in("id", allInvoiceIds.slice(0, 1000));

      if (details) {
        for (const inv of details) {
          invoiceMap[inv.id as string] = inv as unknown as InvoiceDetail;
        }
      }
    }

    return { entries, invoiceMap };
  } catch {
    return empty;
  }
});
