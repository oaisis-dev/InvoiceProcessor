/**
 * Cooldown rules -- suppress duplicate notifications for noisy events.
 *
 * Prevents notification storms by enforcing per-resource time windows.
 * If a matching event was dispatched within the cooldown period, the new
 * event is skipped (marked as "skipped").
 */

import {
  ActivityEventType,
  type ActivityEvent,
  type SupabaseClient,
} from "./models.ts";

// Cooldown rules: event_type -> minimum interval (in minutes) between
// notifications for the same (resource_type, resource_id).
const COOLDOWN_RULES: Record<string, number> = {
  [ActivityEventType.invoice_processing_failed]: 5,
  [ActivityEventType.invoice_needs_attention]: 5,
  [ActivityEventType.email_inbox_auto_paused]: 30,
};

export class CooldownChecker {
  constructor(private readonly db: SupabaseClient) {}

  async shouldSuppress(event: ActivityEvent): Promise<boolean> {
    const eventType = event.event_type ?? "";
    const cooldownMinutes = COOLDOWN_RULES[eventType];
    if (cooldownMinutes === undefined) return false;

    const { resource_type, resource_id, id: eventId } = event;
    if (!resource_type || !resource_id) return false;

    try {
      const { data } = (await this.db
        .from("activity_events")
        .select("id")
        .eq("event_type", eventType)
        .eq("resource_type", resource_type)
        .eq("resource_id", resource_id)
        .eq("notification_status", "dispatched")
        .neq("id", eventId)
        .gte("processed_at", `now() - interval '${cooldownMinutes} minutes'`)
        .limit(1)) as { data: unknown[] | null };

      if (data && data.length > 0) {
        console.info(
          `Cooldown suppressed event ${eventId} (${eventType}) for resource ${resource_type}/${resource_id} (recent dispatch within ${cooldownMinutes}m)`,
        );
        return true;
      }
    } catch (err) {
      // If cooldown check fails, don't suppress -- better to send a duplicate
      console.warn(`Cooldown check failed for ${eventId}:`, err);
    }

    return false;
  }
}
