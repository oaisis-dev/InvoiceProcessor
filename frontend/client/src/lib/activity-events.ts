/**
 * Activity event helpers — dual-write alongside existing audit_logs.
 *
 * Two variants:
 * - appendActivityEvent(): for routes that use requireAuthContext() —
 *   proxies through backend-api which handles DB write + Pub/Sub publish.
 * - appendActivityEventAdmin(): for routes that use raw auth() + admin
 *   client (claim, decline, onboarding) — calls Supabase RPC directly.
 *
 * Both are fire-and-forget: failures are logged, never block the caller.
 */

import { proxyToBackendApi } from "@/lib/backend-api";
import { createAdminClient } from "@/lib/supabase/admin";

type ActivityEventParams = {
  eventType: string;
  category: string;
  severity: string;
  resourceType?: string;
  resourceId?: string;
  notificationPolicy: string;
  payload?: Record<string, unknown>;
  dedupeKey?: string;
};

/**
 * Create an activity event via backend-api (requires requireAuthContext()).
 * Fire-and-forget — never throws.
 */
export async function appendActivityEvent(
  params: ActivityEventParams
): Promise<string | null> {
  try {
    const res = await proxyToBackendApi("/api/org/activity-events", {
      method: "POST",
      body: {
        event_type: params.eventType,
        category: params.category,
        severity: params.severity,
        resource_type: params.resourceType ?? null,
        resource_id: params.resourceId ?? null,
        notification_policy: params.notificationPolicy,
        payload: params.payload ?? {},
        dedupe_key: params.dedupeKey ?? null,
      },
    });
    if (res.status >= 400) return null;
    const data = await res.json();
    return (data.activity_event_id as string) ?? null;
  } catch (error) {
    console.error("Failed to append activity event:", error);
    return null;
  }
}

type AdminActivityEventParams = ActivityEventParams & {
  orgId?: string | null;
  actorUserId?: string | null;
};

/**
 * Create an activity event via admin Supabase client (RPC).
 * For routes without standard auth context (claim, decline, onboarding).
 * Fire-and-forget — never throws.
 */
export async function appendActivityEventAdmin(
  params: AdminActivityEventParams
): Promise<string | null> {
  try {
    const adminSupabase = createAdminClient();
    const { data } = await adminSupabase.rpc("append_activity_event", {
      p_org_id: params.orgId ?? null,
      p_actor_user_id: params.actorUserId ?? null,
      p_event_type: params.eventType,
      p_category: params.category,
      p_severity: params.severity,
      p_resource_type: params.resourceType ?? null,
      p_resource_id: params.resourceId ?? null,
      p_notification_policy: params.notificationPolicy,
      p_payload: params.payload ?? {},
      p_dedupe_key: params.dedupeKey ?? null,
    });
    return (data as string) ?? null;
  } catch (error) {
    console.error("Failed to append activity event (admin):", error);
    return null;
  }
}
