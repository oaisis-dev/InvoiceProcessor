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
import { uploadFile } from "@/lib/storage/supabase-storage";

type RequestBody = {
  ids?: unknown;
  format?: unknown;
  hiddenColumnKeys?: unknown;
  includeLineItems?: unknown;
  theme?: unknown;
};

export async function POST(request: NextRequest) {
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
  const theme = body.theme === "dark" ? "dark" as const : "light" as const;

  // For preview: use lightweight auth (skip Clerk token exchange)
  // For xlsx: use full auth context (needed for status updates)
  let context;
  if (format === "preview") {
    const { auth } = await import("@clerk/nextjs/server");
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: { message: "Unauthorized" } }, { status: 401 });
    }
    const supabase = createAdminClient();
    const { data: user } = await supabase
      .from("users")
      .select("id, org_id, role, location_id")
      .or(`external_id.eq.${userId},clerk_dev_id.eq.${userId},clerk_prod_id.eq.${userId}`)
      .maybeSingle();
    if (!user) {
      return NextResponse.json({ error: { message: "User not found" } }, { status: 403 });
    }
    context = {
      clerkUserId: userId,
      appUserId: user.id as string,
      orgId: user.org_id as string,
      role: (user.role ?? "staff") as "admin" | "manager" | "staff",
      locationId: (user.location_id as string | null) ?? null,
      supabase,
    };
  } else {
    const authResult = await requireAuthContext();
    if (authResult.error) return authResult.error;
    context = authResult.context;

    const roleError = assertRole(context, ["admin", "manager"]);
    if (roleError) return roleError;
  }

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
    theme,
  );

  // ---------- Status transitions + activity log ----------
  const now = new Date().toISOString();
  const allIds = payload.invoices.map((inv) => inv.id);

  if (allIds.length > 0) {
    const { error: updateError } = await context.supabase
      .from("invoices")
      .update({ status: "exported", exported_at: now })
      .in("id", allIds);
    if (updateError) {
      console.error(
        `[export-selected] Failed to update invoices to exported: ${updateError.message}`,
      );
    }
  }

  const filename = `invoices-${now.slice(0, 10)}.xlsx`;

  // ---------- Save Excel file to Supabase Storage + record in DB ----------
  const storedPath = `exports/${context.orgId}/${now.slice(0, 10)}/${Date.now()}-${filename}`;
  try {
    const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer as unknown as ArrayBuffer);
    await uploadFile(
      storedPath,
      buf,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );

    const totalAmount = payload.invoices.reduce(
      (sum, inv) => sum + (inv.total_amount ?? 0),
      0,
    );

    await context.supabase.from("excel_exports").insert({
      org_id: context.orgId,
      filename,
      stored_path: storedPath,
      invoice_ids: payload.invoices.map((inv) => inv.id),
      invoice_count: payload.invoices.length,
      total_amount: totalAmount,
      file_size: buf.byteLength,
      created_by: context.appUserId,
    });
  } catch (err) {
    // Don't fail the download if save fails — user still gets the file
    console.error(
      `[export-selected] Failed to save Excel to GCS: ${err instanceof Error ? err.message : err}`,
    );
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
          invoice_number: inv.invoice_number ?? "",
          total: inv.total_amount ?? "",
          export_target: "download",
          export_mode: "multi_selected",
          selected_count: payload.invoices.length,
        },
      }),
    ),
  );

  revalidatePath("/invoices");
  revalidatePath("/invoices/excel-files");

  return new Response(buffer as unknown as BodyInit, {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
