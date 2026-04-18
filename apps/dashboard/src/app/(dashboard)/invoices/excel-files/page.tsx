import { Suspense } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentAppUser } from "@/lib/queries/settings";
import { ExcelFilesClient } from "./excel-files-client";

async function ExcelFilesContent() {
  const user = await getCurrentAppUser();
  if (!user) return <ExcelFilesClient exports={[]} />;

  const supabase = createAdminClient();

  // Run both queries in parallel — use whichever has data
  const [exportsResult, invoicesResult] = await Promise.all([
    supabase
      .from("excel_exports")
      .select("id, filename, invoice_count, total_amount, file_size, created_at, invoice_ids")
      .eq("org_id", user.org_id)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("invoices")
      .select("id, vendor_name, invoice_number, total_amount, exported_at")
      .eq("org_id", user.org_id)
      .eq("status", "exported")
      .not("exported_at", "is", null)
      .order("exported_at", { ascending: false })
      .limit(200),
  ]);

  // Prefer saved exports if available
  const savedExports = exportsResult.data;
  if (!exportsResult.error && savedExports && savedExports.length > 0) {
    return <ExcelFilesClient exports={savedExports} />;
  }

  // Fallback: build virtual entries from exported invoices
  const invoices = invoicesResult.data;
  if (!invoices || invoices.length === 0) {
    return <ExcelFilesClient exports={[]} />;
  }

  const groups = new Map<string, typeof invoices>();
  for (const inv of invoices) {
    const date = inv.exported_at
      ? new Date(inv.exported_at).toISOString().slice(0, 10)
      : "unknown";
    const group = groups.get(date) ?? [];
    group.push(inv);
    groups.set(date, group);
  }

  const virtualExports = Array.from(groups.entries()).map(([date, invs]) => ({
    id: `legacy-${date}`,
    filename: `invoices-${date}.xlsx`,
    invoice_count: invs.length,
    total_amount: invs.reduce((s, i) => s + (i.total_amount ?? 0), 0),
    file_size: null,
    created_at: invs[0].exported_at ?? date,
    invoice_ids: invs.map((i) => i.id),
  }));

  return <ExcelFilesClient exports={virtualExports} />;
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
