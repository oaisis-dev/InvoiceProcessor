/** Repository for activity_events table. */

import { SupabaseClientManager } from "@invoiceprocessor/shared";

const TABLE = "activity_events";

export class ActivityEventRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  /**
   * Insert an activity event via the RPC function (idempotent).
   * Returns the new event ID, or null if deduplicated.
   */
  async append(params: {
    org_id: string | null;
    actor_user_id: string | null;
    event_type: string;
    category: string;
    severity: string;
    resource_type: string | null;
    resource_id: string | null;
    notification_policy: string;
    payload?: Record<string, unknown>;
    dedupe_key?: string | null;
  }): Promise<string | null> {
    const { data, error } = await this.db.client.rpc("append_activity_event", {
      p_org_id: params.org_id,
      p_actor_user_id: params.actor_user_id,
      p_event_type: params.event_type,
      p_category: params.category,
      p_severity: params.severity,
      p_resource_type: params.resource_type,
      p_resource_id: params.resource_id,
      p_notification_policy: params.notification_policy,
      p_payload: params.payload ?? {},
      p_dedupe_key: params.dedupe_key ?? null,
    });
    if (error) throw error;
    return (data as string | null) ?? null;
  }

  /** Fetch a single activity event by ID. */
  async getById(eventId: string): Promise<Record<string, unknown> | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("id", eventId)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  /**
   * CAS: set notification_status from 'pending' to 'processing'.
   * Returns true if the claim succeeded (we own the event).
   */
  async claimPending(eventId: string): Promise<boolean> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .update({ notification_status: "processing" })
      .eq("id", eventId)
      .eq("notification_status", "pending")
      .select();
    if (error) throw error;
    return (data ?? []).length > 0;
  }

  /** Mark an event as dispatched after notifications have been created. */
  async markDispatched(eventId: string): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .update({ notification_status: "dispatched", processed_at: "now()" })
      .eq("id", eventId);
    if (error) throw error;
  }

  /** Mark an event as skipped (e.g. cooldown suppressed). */
  async markSkipped(eventId: string): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .update({ notification_status: "skipped", processed_at: "now()" })
      .eq("id", eventId);
    if (error) throw error;
  }

  /** Mark an event as failed with an error message. */
  async markFailed(eventId: string, errorMsg: string): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .update({
        notification_status: "failed",
        last_error: errorMsg,
        processed_at: "now()",
      })
      .eq("id", eventId);
    if (error) throw error;
  }

  /** Find pending/processing events older than the given threshold. */
  async listStale(olderThanMinutes = 2): Promise<Record<string, unknown>[]> {
    const cutoff = new Date(Date.now() - olderThanMinutes * 60 * 1000).toISOString();
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .in("notification_status", ["pending", "processing"])
      .lt("created_at", cutoff)
      .order("created_at", { ascending: true });
    if (error) throw error;
    return (data as Record<string, unknown>[]) ?? [];
  }

  /** List activity events for a specific resource (e.g. invoice history). */
  async listForResource(
    orgId: string,
    resourceType: string,
    resourceId: string,
    limit = 50,
  ): Promise<Record<string, unknown>[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("org_id", orgId)
      .eq("resource_type", resourceType)
      .eq("resource_id", resourceId)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw error;
    return data ?? [];
  }
}
