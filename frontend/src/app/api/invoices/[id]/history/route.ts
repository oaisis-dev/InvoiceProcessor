import { NextRequest, NextResponse } from "next/server";
import { assertLocationAccess, requireAuthContext } from "@/lib/authz";
import { createAdminClient } from "@/lib/supabase/admin";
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

type ActivityEventRow = {
  id: string;
  actor_user_id: string | null;
  event_type: string;
  resource_type: string | null;
  resource_id: string | null;
  payload: Record<string, unknown> | null;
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

  // Dual-read: fetch from both audit_logs and activity_events
  const [auditResult, activityResult] = await Promise.all([
    context.supabase
      .from("audit_logs")
      .select("id, user_id, action, resource_type, resource_id, changes, created_at")
      .eq("org_id", context.orgId)
      .eq("resource_type", "invoice")
      .eq("resource_id", id)
      .order("created_at", { ascending: true }),
    createAdminClient()
      .from("activity_events")
      .select("id, actor_user_id, event_type, resource_type, resource_id, payload, created_at")
      .eq("org_id", context.orgId)
      .eq("resource_type", "invoice")
      .eq("resource_id", id)
      .order("created_at", { ascending: true }),
  ]);

  if (auditResult.error) {
    return NextResponse.json(
      { error: `Failed to fetch invoice history: ${auditResult.error.message}` },
      { status: 500 }
    );
  }

  const auditLogs = (auditResult.data ?? []) as AuditLogRow[];
  const activityEvents = (activityResult.data ?? []) as ActivityEventRow[];

  // Merge both sources into a unified history
  const entries: InvoiceHistoryEntry[] = [];
  const seenTimestamps = new Set<string>();

  for (const row of auditLogs) {
    entries.push({
      id: row.id,
      action: row.action,
      resource_type: row.resource_type,
      resource_id: row.resource_id,
      changes: row.changes,
      created_at: row.created_at,
      actor: null, // resolved below
    });
    seenTimestamps.add(row.created_at);
  }

  // Add activity events not already represented by audit logs (dedupe by timestamp)
  for (const row of activityEvents) {
    if (seenTimestamps.has(row.created_at)) continue;
    entries.push({
      id: row.id,
      action: row.event_type,
      resource_type: row.resource_type ?? "invoice",
      resource_id: row.resource_id,
      changes: row.payload,
      created_at: row.created_at,
      actor: null,
    });
  }

  // Sort by created_at ascending
  entries.sort((a, b) => a.created_at.localeCompare(b.created_at));

  // Resolve actor info
  const userIds = [
    ...new Set([
      ...auditLogs.map((r) => r.user_id),
      ...activityEvents.map((r) => r.actor_user_id),
    ].filter(Boolean)),
  ] as string[];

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

  // Attach actors: look up user_id from audit logs or actor_user_id from activity events
  const auditUserMap = new Map(auditLogs.map((r) => [r.id, r.user_id]));
  const activityUserMap = new Map(activityEvents.map((r) => [r.id, r.actor_user_id]));

  const history = entries.map((entry) => {
    const userId = auditUserMap.get(entry.id) ?? activityUserMap.get(entry.id) ?? null;
    return {
      ...entry,
      actor: userId ? actorMap[userId] ?? null : null,
    };
  });

  return NextResponse.json({ history });
}
