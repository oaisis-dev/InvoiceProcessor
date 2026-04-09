/** Registry of all active reminder scanners. */

import { ReviewReminderScanner } from "./review-reminder.ts";
import type { ReminderScanner } from "./types.ts";

/**
 * Create all registered scanners with config from environment.
 *
 * To add a new reminder type:
 * 1. Create a scanner class implementing ReminderScanner
 * 2. Add it to the array below
 */
export function createScanners(): ReminderScanner[] {
  return [
    new ReviewReminderScanner({
      staleThresholdHours: Number(process.env.REMINDER_STALE_HOURS) || 48,
      maxReminders: Number(process.env.REMINDER_MAX_COUNT) || 5,
      batchLimit: 200,
    }),
    // Future scanners:
    // new ProcessingStuckScanner({ ... }),
    // new ExportPendingScanner({ ... }),
  ];
}
