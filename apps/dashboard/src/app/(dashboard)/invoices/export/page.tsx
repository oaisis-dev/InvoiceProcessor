/**
 * /invoices/export?ids=...
 *
 * Server component prefetches export data using the admin client (no extra
 * auth round-trips — the dashboard layout already validated the session).
 */

import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentAppUser } from "@/lib/queries/settings";
import { prepareExportData } from "@/lib/export/prepare-export";
import { ExportPageRoot } from "./export-page-root";
import type { PreviewResponse } from "./use-preview-and-download";

function parseIds(raw: string | string[] | undefined): string[] {
  if (raw == null) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  const out = new Set<string>();
  for (const entry of list) {
    for (const piece of entry.split(",")) {
      const trimmed = piece.trim();
      if (trimmed.length > 0) out.add(trimmed);
    }
  }
  return Array.from(out);
}

export default async function ExportInvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const ids = parseIds(params.ids);

  let prefetchedData: PreviewResponse | null = null;

  if (ids.length > 0) {
    try {
      const user = await getCurrentAppUser();
      if (user) {
        const supabase = createAdminClient();
        const context = {
          clerkUserId: "",
          appUserId: user.id,
          orgId: user.org_id,
          role: (user.role ?? "staff") as "admin" | "manager" | "staff",
          locationId: null,
          supabase,
        };

        const payload = await prepareExportData(supabase, context, { ids });

        prefetchedData = {
          columns: payload.columns.map((c) => ({
            field_key: c.field_key,
            display_name: c.display_name,
            section_type: c.section_type as "header" | "summary",
            value_type_code: c.value_type_code,
          })),
          rows: payload.rows.map((r) => ({
            invoice_id: r.invoiceId,
            cells: r.cells.map((c) => ({
              display: c.display,
              align: c.align ?? null,
            })),
            missing_extracted_data: r.missingExtractedData,
          })),
          invoices: payload.invoices.map((inv) => ({
            id: inv.id as string,
            status: (inv.status as string) ?? null,
            vendor_name: (inv.vendor_name as string) ?? null,
            invoice_number: (inv.invoice_number as string) ?? null,
          })),
          line_items: payload.lineItems.map((li) => ({
            invoice_id: li.invoice_id as string,
            sort_order: (li.sort_order as number) ?? null,
            item_code: (li.item_code as string) ?? null,
            description: (li.description as string) ?? null,
            quantity: (li.quantity as number) ?? null,
            size: (li.size as string) ?? null,
            unit: (li.unit as string) ?? null,
            unit_price: (li.unit_price as number) ?? null,
            extended_price: (li.extended_price as number) ?? null,
            tax_amount: (li.tax_amount as number) ?? null,
            category: (li.category as string) ?? null,
            account: (li.account as number) ?? null,
            sub_account: (li.sub_account as number) ?? null,
          })),
          warnings: payload.warnings.map((w) => ({
            code: w.code,
            message: w.message,
            details: w.details,
          })),
          column_source: payload.columnSource,
          counts: {
            requested: payload.requestedIds.length,
            resolved: payload.invoices.length,
            missing: payload.missingIds.length,
            inaccessible: payload.inaccessibleIds.length,
            line_items: payload.lineItems.length,
          },
        };
      }
    } catch {
      // Fall through — client will fetch
    }
  }

  return <ExportPageRoot initialIds={ids} prefetchedData={prefetchedData} />;
}
