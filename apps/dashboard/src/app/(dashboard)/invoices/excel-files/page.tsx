export const dynamic = "force-dynamic";

import { Suspense } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentAppUser } from "@/lib/queries/settings";
import { ExcelFilesClient } from "./excel-files-client";

interface ExcelFileEntry {
  id: string;
  filename: string;
  invoice_count: number;
  total_amount: number | null;
  file_size: number | null;
  created_at: string;
  invoice_ids: string[];
}

async function ExcelFilesContent() {
  const user = await getCurrentAppUser();
  if (!user) return <ExcelFilesClient exports={[]} />;

  const supabase = createAdminClient();
  const entries: ExcelFileEntry[] = [];
  const seenInvoiceIds = new Set<string>();

  // Source 1: excel_exports table (each row = one saved file, never lost)
  const { data: savedExports, error: exportsError } = await supabase
    .from("excel_exports")
    .select("id, filename, invoice_count, total_amount, file_size, created_at, invoice_ids")
    .eq("org_id", user.org_id)
    .order("created_at", { ascending: false })
    .limit(200);

  if (!exportsError && savedExports) {
    for (const row of savedExports) {
      entries.push(row);
      for (const id of (row.invoice_ids ?? [])) {
        seenInvoiceIds.add(id);
      }
    }
  }

  // Source 2: invoices with exported_at (catches older exports not in the table)
  const { data: invoices } = await supabase
    .from("invoices")
    .select("id, vendor_name, invoice_number, total_amount, exported_at")
    .eq("org_id", user.org_id)
    .not("exported_at", "is", null)
    .order("exported_at", { ascending: false })
    .limit(500);

  if (invoices && invoices.length > 0) {
    // Only include invoices not already covered by excel_exports
    const remaining = invoices.filter((inv) => !seenInvoiceIds.has(inv.id));

    if (remaining.length > 0) {
      // Group by exact exported_at timestamp
      const groups = new Map<string, typeof remaining>();
      for (const inv of remaining) {
        const key = inv.exported_at ?? "unknown";
        const group = groups.get(key) ?? [];
        group.push(inv);
        groups.set(key, group);
      }

      for (const [timestamp, invs] of groups) {
        const date = timestamp !== "unknown"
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

  // Sort all entries by created_at descending
  entries.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  return <ExcelFilesClient exports={entries} />;
}

export default function ExcelFilesPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">
          Excel Files
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Browse and manage your exported invoice spreadsheets
        </p>
      </div>

      <Suspense fallback={null}>
        <ExcelFilesContent />
      </Suspense>
    </div>
  );
}
