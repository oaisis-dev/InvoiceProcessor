import { NextRequest, NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/auth/authz";
import { getEmailIngestionById } from "@/lib/queries/email-inbox";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/inbox/:id — fetch a single inbox item.
 * ?type=attachment — fetch an attachment with its parent ingestion data.
 * Default — fetch an ingestion with all its attachments.
 */
export async function GET(
  request: NextRequest,
  context: RouteContext,
) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context: auth } = authResult;

  const { id } = await context.params;
  const type = request.nextUrl.searchParams.get("type");

  try {
    if (type === "attachment") {
      // Fetch attachment — try extended columns, fall back to base if they don't exist
      const EXTENDED = "id, invoice_id, filename, stored_path, status, created_at, email_ingestion_id, vendor_name, amount, currency, invoice_date, invoice_number, is_invoice, ingestion:email_ingestions(id, org_id, from_email, subject, display_name, amount, currency, status, created_at, source)";
      const BASE = "id, invoice_id, filename, stored_path, status, created_at, email_ingestion_id, ingestion:email_ingestions(id, org_id, from_email, subject, status, created_at)";

      let data: Record<string, unknown> | null = null;
      {
        const extended = await auth.supabase
          .from("email_attachments")
          .select(EXTENDED)
          .eq("id", id)
          .single();
        if (!extended.error) {
          data = extended.data as Record<string, unknown> | null;
        } else {
          const base = await auth.supabase
            .from("email_attachments")
            .select(BASE)
            .eq("id", id)
            .single();
          if (!base.error) {
            data = base.data as Record<string, unknown> | null;
          }
        }
      }

      if (!data) {
        return NextResponse.json(
          { error: { message: "Attachment not found" } },
          { status: 404 },
        );
      }

      // Find linked invoice: by invoice_id first, then by stored_path
      let invoice: Record<string, unknown> | null = null;
      if (typeof data.invoice_id === "string" && data.invoice_id.length > 0) {
        const { data: invoiceRow, error: invoiceError } = await auth.supabase
          .from("invoices")
          .select("id, status, vendor_name, total_amount, raw_extraction, metadata")
          .eq("id", data.invoice_id)
          .maybeSingle();
        if (invoiceError) {
          return NextResponse.json(
            { error: { message: `Failed to fetch linked invoice: ${invoiceError.message}` } },
            { status: 500 },
          );
        }
        invoice = (invoiceRow as Record<string, unknown> | null) ?? null;
      }

      // Fallback: match by stored_path or original_filename if no invoice_id link
      if (!invoice) {
        const orConditions: string[] = [];
        if (typeof data.stored_path === "string" && data.stored_path.length > 0) {
          orConditions.push(`stored_path.eq.${data.stored_path}`);
        }
        if (typeof data.filename === "string" && data.filename.length > 0) {
          orConditions.push(`original_filename.eq.${data.filename}`);
        }
        if (orConditions.length > 0) {
          const { data: fallbackMatch } = await auth.supabase
            .from("invoices")
            .select("id, status, vendor_name, total_amount, raw_extraction, metadata")
            .or(orConditions.join(","))
            .limit(1)
            .maybeSingle();
          if (fallbackMatch) {
            invoice = fallbackMatch as Record<string, unknown>;
          }
        }
      }

      return NextResponse.json({ ...data, invoice });
    }

    // Default: fetch ingestion with attachments
    const item = await getEmailIngestionById(id);
    if (!item) {
      return NextResponse.json(
        { error: { message: "Item not found" } },
        { status: 404 },
      );
    }
    return NextResponse.json(item);
  } catch (error) {
    return NextResponse.json(
      { error: { message: error instanceof Error ? error.message : "Failed to fetch item" } },
      { status: 500 },
    );
  }
}

/**
 * PATCH /api/inbox/:id — update an inbox item (status, display_name, amount, etc.)
 */
export async function PATCH(
  request: NextRequest,
  context: RouteContext,
) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context: auth } = authResult;
  const { id } = await context.params;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: { message: "Invalid JSON body" } },
      { status: 400 },
    );
  }

  // Only allow specific fields to be updated
  const allowedFields = ["status", "display_name", "amount", "currency", "website"];
  const updates: Record<string, unknown> = {};
  for (const field of allowedFields) {
    if (field in body) {
      updates[field] = body[field];
    }
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { error: { message: "No valid fields to update" } },
      { status: 400 },
    );
  }

  updates.updated_at = new Date().toISOString();

  const { data, error } = await auth.supabase
    .from("email_ingestions")
    .update(updates)
    .eq("id", id)
    .select("*")
    .single();

  if (error) {
    return NextResponse.json(
      { error: { message: `Failed to update: ${error.message}` } },
      { status: 500 },
    );
  }

  return NextResponse.json(data);
}

/**
 * DELETE /api/inbox/:id — delete a single inbox item.
 */
export async function DELETE(
  _request: NextRequest,
  context: RouteContext,
) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context: auth } = authResult;
  const { id } = await context.params;

  const { error } = await auth.supabase
    .from("email_ingestions")
    .delete()
    .eq("id", id);

  if (error) {
    return NextResponse.json(
      { error: { message: `Failed to delete: ${error.message}` } },
      { status: 500 },
    );
  }

  return NextResponse.json({ deleted: true });
}
