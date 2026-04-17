import { Suspense } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentAppUser } from "@/lib/queries/settings";
import { ExcelFilesClient } from "./excel-files-client";

async function ExcelFilesContent() {
  const user = await getCurrentAppUser();
  if (!user) return <ExcelFilesClient invoices={[]} />;

  const supabase = createAdminClient();
  const { data } = await supabase
    .from("invoices")
    .select(
      "id, vendor_name, invoice_number, invoice_date, total_amount, status, exported_at, original_filename",
    )
    .eq("org_id", user.org_id)
    .eq("status", "exported")
    .not("exported_at", "is", null)
    .order("exported_at", { ascending: false })
    .limit(200);

  return <ExcelFilesClient invoices={data ?? []} />;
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
