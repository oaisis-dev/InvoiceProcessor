import { NextRequest, NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/auth/authz";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * GET /api/invoices/activity-log
 *
 * Returns a chronological activity log for the current org, scoped to
 * invoice-related events.  Supports filtering via query params:
 *
 *   ?category=invoice           (default: invoice)
 *   ?eventType=invoice.approved&eventType=invoice.exported  (repeatable)
 *   ?actorId=<uuid>
 *   ?dateFrom=YYYY-MM-DD
 *   ?dateTo=YYYY-MM-DD
 *   ?limit=200                  (default: 200, max 500)
 */
export async function GET(request: NextRequest) {
  const authResult = await requireAuthContext();
  if (authResult.error) return authResult.error;
  const { context } = authResult;

  const { searchParams } = request.nextUrl;
  const category = searchParams.get("category") ?? "invoice";
  const eventTypes = searchParams.getAll("eventType");
  const actorId = searchParams.get("actorId");
  // `resourceId` can be repeated for multi-select (e.g. ?resourceId=a&resourceId=b)
  const resourceIds = searchParams.getAll("resourceId");
  const resourceType = searchParams.get("resourceType");
  const dateFrom = searchParams.get("dateFrom");
  const dateTo = searchParams.get("dateTo");
  const limitParam = searchParams.get("limit");
  const limit = limitParam
    ? Math.min(500, Math.max(1, parseInt(limitParam, 10) || 200))
    : 200;

  const admin = createAdminClient();

  let query = admin
    .from("activity_events")
    .select(
      "id, event_type, category, severity, resource_type, resource_id, payload, actor_user_id, created_at",
    )
    .eq("org_id", context.orgId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (category && category !== "all") {
    query = query.eq("category", category);
  }
  if (eventTypes.length > 0) {
    query = query.in("event_type", eventTypes);
  }
  if (actorId) {
    query = query.eq("actor_user_id", actorId);
  }
  if (resourceIds.length === 1) {
    query = query.eq("resource_id", resourceIds[0]!);
  } else if (resourceIds.length > 1) {
    query = query.in("resource_id", resourceIds);
  }
  if (resourceType) {
    query = query.eq("resource_type", resourceType);
  }
  if (dateFrom) {
    query = query.gte("created_at", dateFrom);
  }
  if (dateTo) {
    // Include the whole day
    query = query.lt("created_at", `${dateTo}T23:59:59.999Z`);
  }

  const { data: events, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const rows = events ?? [];

  // Hydrate actor display names in one batched query
  const actorIds = Array.from(
    new Set(
      rows
        .map((r) => r.actor_user_id as string | null)
        .filter((v): v is string => v !== null),
    ),
  );
  const actorMap = new Map<string, { id: string; name: string | null; email: string | null }>();
  if (actorIds.length > 0) {
    const { data: users } = await admin
      .from("users")
      .select("id, email, display_name")
      .in("id", actorIds);
    for (const u of users ?? []) {
      actorMap.set(u.id as string, {
        id: u.id as string,
        name: (u.display_name as string) ?? null,
        email: (u.email as string) ?? null,
      });
    }
  }

  const hydrated = rows.map((row) => ({
    ...row,
    actor: row.actor_user_id ? actorMap.get(row.actor_user_id as string) ?? null : null,
  }));

  return NextResponse.json({ events: hydrated });
}
