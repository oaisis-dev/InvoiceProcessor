/**
 * Review reminder scanner — finds invoices stuck in ready_for_review
 * and creates reminder activity events.
 *
 * Dedup: one reminder per invoice per calendar day (UTC).
 * Max reminders: stops after N reminders per invoice.
 */

import {
  ActivityEventType,
  NotificationCategory,
  NotificationPolicy,
} from "../models.ts";
import type { ReminderScanDeps, ReminderScanResult, ReminderScanner } from "./types.ts";

export interface ReviewReminderOptions {
  /** Hours since processed_at before first reminder. Default: 48 */
  staleThresholdHours: number;
  /** Max reminders per invoice before giving up. Default: 5 */
  maxReminders: number;
  /** Max invoices to scan per run. Default: 200 */
  batchLimit: number;
}

export class ReviewReminderScanner implements ReminderScanner {
  readonly name = "review-reminder";

  constructor(private readonly opts: ReviewReminderOptions) {}

  async scan(deps: ReminderScanDeps): Promise<ReminderScanResult> {
    const { db } = deps;
    const { staleThresholdHours, maxReminders, batchLimit } = this.opts;

    const cutoff = new Date(
      Date.now() - staleThresholdHours * 60 * 60 * 1000,
    ).toISOString();

    // 1. Find stale invoices
    const result = (await db
      .from("invoices")
      .select("id, org_id, uploaded_by, vendor_name, total_amount, processed_at")
      .eq("status", "ready_for_review")
      .lt("processed_at", cutoff)
      .order("processed_at", { ascending: true })
      .limit(batchLimit)) as { data: Record<string, unknown>[] | null; error: unknown };

    if (result.error) {
      console.error(
        `review-reminder: invoice query failed: ${JSON.stringify(result.error)}`,
      );
      return { scanner: this.name, scanned: 0, created: 0, skipped: 0, errors: 1 };
    }

    const staleInvoices = result.data ?? [];
    let created = 0;
    let skipped = 0;
    let errors = 0;

    const todayUtc = new Date().toISOString().slice(0, 10); // YYYY-MM-DD

    for (const invoice of staleInvoices) {
      try {
        // 2. Check how many reminders already sent for this invoice
        const { data: countData } = (await db
          .from("activity_events")
          .select("id")
          .eq("event_type", ActivityEventType.invoice_review_reminder)
          .eq("resource_type", "invoice")
          .eq("resource_id", invoice.id as string)
          .eq("notification_status", "dispatched")
          .limit(maxReminders)) as { data: unknown[] | null };

        if ((countData ?? []).length >= maxReminders) {
          skipped++;
          continue;
        }

        // 3. Compute hours waiting
        if (!invoice.processed_at) {
          skipped++;
          continue;
        }
        const processedAt = new Date(invoice.processed_at as string).getTime();
        const hoursWaiting = Math.round((Date.now() - processedAt) / 3_600_000);

        // 4. Create activity event via RPC (idempotent via dedupe_key)
        const dedupeKey = `review-reminder:${invoice.id}:${todayUtc}`;

        const { data: eventId, error } = await db.rpc("append_activity_event", {
          p_org_id: invoice.org_id as string,
          p_actor_user_id: null,
          p_event_type: ActivityEventType.invoice_review_reminder,
          p_category: NotificationCategory.invoice,
          p_severity: "info",
          p_resource_type: "invoice",
          p_resource_id: invoice.id as string,
          p_notification_policy: NotificationPolicy.uploader_or_managers,
          p_payload: {
            vendor_name: (invoice.vendor_name as string) ?? "Unknown vendor",
            total: invoice.total_amount,
            hours_waiting: hoursWaiting,
            uploaded_by_user_id: invoice.uploaded_by,
          },
          p_dedupe_key: dedupeKey,
        });

        if (error) {
          console.error(
            `review-reminder.rpc_failed invoice=${invoice.id} error=${String(error)}`,
          );
          errors++;
          continue;
        }

        if (eventId) {
          created++;
        } else {
          skipped++; // deduped — already reminded today
        }
      } catch (err) {
        console.error(
          `review-reminder.scan_failed invoice=${invoice.id} error=${String(err)}`,
        );
        errors++;
      }
    }

    return {
      scanner: this.name,
      scanned: staleInvoices.length,
      created,
      skipped,
      errors,
    };
  }
}
