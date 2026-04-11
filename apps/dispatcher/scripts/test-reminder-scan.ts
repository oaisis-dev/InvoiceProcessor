/**
 * Manual test script for the review reminder scanner.
 *
 * Runs ReviewReminderScanner against a real Supabase instance.
 * Bypasses the HTTP layer and DispatchDeps wiring.
 *
 * Usage:
 *   # Set env vars, then:
 *   bun run apps/dispatcher/scripts/test-reminder-scan.ts
 *
 * Required env vars:
 *   SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 *
 * Optional env vars:
 *   REMINDER_STALE_HOURS  (default: 48)
 *   REMINDER_MAX_COUNT    (default: 5)
 */

import { createClient } from "@supabase/supabase-js";
import { ReviewReminderScanner } from "../src/reminders/review-reminder.ts";
import type { SupabaseClient } from "../src/models.ts";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY env vars");
  process.exit(1);
}

const client = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// The real supabase-js client satisfies our minimal SupabaseClient interface
const db = client as unknown as SupabaseClient;

const scanner = new ReviewReminderScanner({
  staleThresholdHours: Number(process.env.REMINDER_STALE_HOURS) || 48,
  maxReminders: Number(process.env.REMINDER_MAX_COUNT) || 5,
  batchLimit: 200,
});

console.log("Running review reminder scan...");
console.log(`  staleThresholdHours: ${process.env.REMINDER_STALE_HOURS || 48}`);
console.log(`  maxReminders:        ${process.env.REMINDER_MAX_COUNT || 5}`);
console.log("");

const start = Date.now();
const result = await scanner.scan({ db });
const elapsed = Date.now() - start;

console.log("Scan complete:");
console.log(JSON.stringify(result, null, 2));
console.log(`\nElapsed: ${elapsed}ms`);

if (result.created > 0) {
  console.log("\nVerifying created events in activity_events table...");
  const { data } = await client
    .from("activity_events")
    .select("id, event_type, resource_id, notification_status, dedupe_key, payload, created_at")
    .eq("event_type", "invoice.review_reminder")
    .order("created_at", { ascending: false })
    .limit(result.created);
  console.log(JSON.stringify(data, null, 2));
}

process.exit(0);
