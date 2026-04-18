export const dynamic = "force-dynamic";

import { Suspense } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentAppUser } from "@/lib/queries/settings";
import { ExcelFilesClient } from "./excel-files-client";

async function ExcelFilesContent() {
  const user = await getCurrentAppUser();
  if (!user) return <ExcelFilesClient exports={[]} />;

  const supabase = createAdminClient();

  const { data: invoices } = await supabase
    .from("invoices")
    .select("id, vendor_name, invoice_number, total_amount, exported_at")
    .eq("org_id", user.org_id)
    .eq("status", "exported")
    .not("exported_at", "is", null)
    .order("exported_at", { ascending: false })
    .limit(500);

  if (!invoices || invoices.length === 0) {
    return <ExcelFilesClient exports={[]} />;
  }

  // Group by exact exported_at timestamp — invoices saved together in one
  // "Save to Files" click share the exact same timestamp from the single
  // UPDATE call, so they form one file entry.
  const groups = new Map<string, typeof invoices>();
  for (const inv of invoices) {
    const key = inv.exported_at ?? "unknown";
    const group = groups.get(key) ?? [];
    group.push(inv);
    groups.set(key, group);
  }

  const exports = Array.from(groups.entries()).map(([timestamp, invs]) => {
    const date = timestamp !== "unknown"
      ? new Date(timestamp).toISOString().slice(0, 10)
      : "unknown";
    return {
      id: `export-${timestamp}`,
      filename: `invoices-${date}.xlsx`,
      invoice_count: invs.length,
      total_amount: invs.reduce((s, i) => s + (i.total_amount ?? 0), 0),
      file_size: null,
      created_at: timestamp,
      invoice_ids: invs.map((i) => i.id),
    };
  });

  return <ExcelFilesClient exports={exports} />;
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
