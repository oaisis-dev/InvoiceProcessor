/**
 * POST /api/invoices/export-selected
 *
 * Body: {
 *   ids: string[],
 *   format?: "xlsx" | "preview",         // default: "xlsx"
 *   hiddenColumnKeys?: string[],         // client-toggled column visibility
 * }
 *
 * `format: "preview"` — returns JSON { columns, rows, warnings, invoices }
 *   so the /invoices/export preview page can render a table without fetching
 *   the full binary. Never changes invoice status; never writes an activity
 *   event. Safe to call repeatedly as the user toggles columns.
 *
 * `format: "xlsx"` (default) — generates the spreadsheet, transitions any
 *   approved/exported invoices to `exported`, appends one activity event per
 *   invoice, and streams the file back as an attachment.
 *
 * Both branches share prepareExportData() so the preview and the downloaded
 * file are built from the same invoice list, column schema, and cell values.
 */

import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { assertRole, requireAuthContext } from "@/lib/auth/authz";
import { appendActivityEvent } from "@/lib/api/activity-events";
import {
  prepareExportData,
  type ExportWarning,
} from "@/lib/export/prepare-export";
import { generateSelectedInvoicesXlsx } from "@/lib/export/generate-selected-xlsx";

type RequestBody = {
  ids?: unknown;
  format?: unknown;
  hiddenColumnKeys?: unknown;
  includeLineItems?: unknown;
};

export async function POST(request: NextRequest) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  const roleError = assertRole(context, ["admin", "manager"]);
  if (roleError) return roleError;

  // ---------- Parse body ----------
  let body: RequestBody = {};
  try {
    body = (await request.json()) as RequestBody;
  } catch {
    return NextResponse.json(
      { error: { message: "Invalid JSON body" } },
      { status: 400 },
    );
  }

  const format: "xlsx" | "preview" =
    body.format === "preview" ? "preview" : "xlsx";

  // ---------- Shared prep ----------
  let payload;
  try {
    payload = await prepareExportData(context.supabase, context, {
      ids: body.ids,
      hiddenColumnKeys: body.hiddenColumnKeys,
      includeLineItems: body.includeLineItems,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to prepare export";
    return NextResponse.json({ error: { message } }, { status: 500 });
  }

  // ---------- Preview branch ----------
  if (format === "preview") {
    return NextResponse.json({
      columns: payload.columns.map((c) => ({
        field_key: c.field_key,
        display_name: c.display_name,
        section_type: c.section_type,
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
        id: inv.id,
        status: inv.status,
        vendor_name: inv.vendor_name,
        invoice_number: inv.invoice_number,
      })),
      line_items: payload.lineItems,
      warnings: payload.warnings,
      column_source: payload.columnSource,
      counts: {
        requested: payload.requestedIds.length,
        resolved: payload.invoices.length,
        missing: payload.missingIds.length,
        inaccessible: payload.inaccessibleIds.length,
        line_items: payload.lineItems.length,
      },
    });
  }

  // ---------- XLSX branch ----------
  // Empty result → no file to send.
  if (payload.invoices.length === 0) {
    const firstWarning: ExportWarning | undefined = payload.warnings[0];
    return NextResponse.json(
      {
        error: {
          message:
            firstWarning?.message ??
            "No invoices available to export.",
          code: firstWarning?.code ?? "EMPTY_RESULT",
        },
        warnings: payload.warnings,
      },
      { status: 400 },
    );
  }

  const buffer = await generateSelectedInvoicesXlsx(
    payload.columns,
    payload.rows,
    {
      invoices: payload.invoices,
      lineItems: payload.lineItems,
    },
  );

  // ---------- Status transitions + activity log ----------
  const now = new Date().toISOString();
  const approvedIds = payload.invoices
    .filter((inv) => inv.status === "approved" || inv.status === "exported")
    .map((inv) => inv.id);

  if (approvedIds.length > 0) {
    const { error: updateError } = await context.supabase
      .from("invoices")
      .update({ status: "exported", exported_at: now })
      .in("id", approvedIds);
    if (updateError) {
      console.error(
        `[export-selected] Failed to update invoices to exported: ${updateError.message}`,
      );
      // Intentionally don't fail the download — the user still gets the file
      // and can retry the transition via /invoices/[id]/export if needed.
    }
  }

  // Fire-and-forget one activity event per invoice actually exported.
  await Promise.all(
    payload.invoices.map((inv) =>
      appendActivityEvent({
        eventType: "invoice.exported",
        category: "invoice",
        severity: "info",
        resourceType: "invoice",
        resourceId: inv.id,
        notificationPolicy: "actor_only",
        payload: {
          vendor_name: inv.vendor_name ?? "",
          total: inv.total_amount ?? "",
          export_target: "download",
          export_mode: "multi_selected",
          selected_count: payload.invoices.length,
        },
      }),
    ),
  );

  revalidatePath("/invoices");

  const filename = `invoices-${now.slice(0, 10)}.xlsx`;

  return new Response(buffer as unknown as BodyInit, {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
