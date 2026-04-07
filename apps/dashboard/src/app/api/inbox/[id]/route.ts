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
      // Fetch attachment with parent ingestion
      const { data, error } = await auth.supabase
        .from("email_attachments")
        .select("id, filename, stored_path, status, created_at, email_ingestion_id, invoice:invoices(id, status, vendor_name), ingestion:email_ingestions(id, org_id, from_email, subject, display_name, amount, currency, status, created_at, source)")
        .eq("id", id)
        .single();

      if (error || !data) {
        return NextResponse.json(
          { error: { message: "Attachment not found" } },
          { status: 404 },
        );
      }
      return NextResponse.json(data);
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
