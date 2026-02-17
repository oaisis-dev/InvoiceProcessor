import { NextRequest, NextResponse } from "next/server";
import { assertLocationAccess, requireAuthContext } from "@/lib/authz";
import type { AuditActorSummary, InvoiceHistoryEntry } from "@/types/database";

type AuditLogRow = {
  id: string;
  user_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  changes: Record<string, unknown> | null;
  created_at: string;
};

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requireAuthContext();
  if (authResult.error) {
    return authResult.error;
  }
  const { context } = authResult;

  const { id } = await params;
  const { data: invoice, error: invoiceError } = await context.supabase
    .from("invoices")
    .select("id, location_id")
    .eq("id", id)
    .single();

  if (invoiceError || !invoice) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  const locationError = assertLocationAccess(
    context,
    (invoice.location_id as string | null) ?? null
  );
  if (locationError) {
    return locationError;
  }

  const { data: rows, error: historyError } = await context.supabase
    .from("audit_logs")
    .select("id, user_id, action, resource_type, resource_id, changes, created_at")
    .eq("org_id", context.orgId)
    .eq("resource_type", "invoice")
    .eq("resource_id", id)
    .order("created_at", { ascending: true });

  if (historyError) {
    return NextResponse.json(
      { error: `Failed to fetch invoice history: ${historyError.message}` },
      { status: 500 }
    );
  }

  const logs = (rows ?? []) as AuditLogRow[];
  const userIds = [...new Set(logs.map((row) => row.user_id).filter(Boolean))] as string[];

  let actorMap: Record<string, AuditActorSummary> = {};
  if (userIds.length > 0) {
    const { data: users, error: usersError } = await context.supabase
      .from("users")
      .select("id, email, display_name")
      .in("id", userIds);

    if (usersError) {
      return NextResponse.json(
        { error: `Failed to fetch history actors: ${usersError.message}` },
        { status: 500 }
      );
    }

    actorMap = Object.fromEntries(
      (users ?? []).map((user) => [
        user.id as string,
        {
          id: user.id as string,
          email: (user.email as string) ?? null,
          display_name: (user.display_name as string | null) ?? null,
        },
      ])
    );
  }

  const history = logs.map<InvoiceHistoryEntry>((row) => ({
    id: row.id,
    action: row.action,
    resource_type: row.resource_type,
    resource_id: row.resource_id,
    changes: row.changes,
    created_at: row.created_at,
    actor: row.user_id ? actorMap[row.user_id] ?? null : null,
  }));

  return NextResponse.json({ history });
}
