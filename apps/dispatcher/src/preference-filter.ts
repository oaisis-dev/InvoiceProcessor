/**
 * Preference filtering -- filters recipients by their notification preferences.
 *
 * Checks in_app_enabled, email_enabled, and minimum_severity per category.
 */

import {
  NotificationSeverity,
  type RecipientInfo,
  type SupabaseClient,
} from "./models.ts";

const SEVERITY_ORDER: Record<string, number> = {
  [NotificationSeverity.info]: 0,
  [NotificationSeverity.warning]: 1,
  [NotificationSeverity.critical]: 2,
};

interface PreferenceRow {
  user_id: string;
  in_app_enabled?: boolean;
  email_enabled?: boolean;
  minimum_severity?: string;
}

export class PreferenceFilter {
  constructor(private readonly db: SupabaseClient) {}

  /** Filter recipients who have in-app notifications enabled for this category. */
  async filterForInApp(
    recipients: RecipientInfo[],
    orgId: string,
    category: string,
    severity: string,
  ): Promise<RecipientInfo[]> {
    if (recipients.length === 0) return [];

    const prefs = await this.loadPreferences(
      recipients.map((r) => r.user_id),
      orgId,
      category,
    );

    const result: RecipientInfo[] = [];
    for (const recipient of recipients) {
      const pref = prefs.get(recipient.user_id);
      if (!pref) {
        // No preference row -> defaults apply (in_app_enabled=true, min_severity=info)
        result.push(recipient);
        continue;
      }
      if (pref.in_app_enabled === false) continue;
      if (!meetsSeverity(severity, pref.minimum_severity ?? "info")) continue;
      result.push(recipient);
    }

    return result;
  }

  /** Filter recipients who have email notifications enabled for this category. */
  async filterForEmail(
    recipients: RecipientInfo[],
    orgId: string,
    category: string,
    severity: string,
  ): Promise<RecipientInfo[]> {
    if (recipients.length === 0) return [];

    const prefs = await this.loadPreferences(
      recipients.map((r) => r.user_id),
      orgId,
      category,
    );

    const result: RecipientInfo[] = [];
    for (const recipient of recipients) {
      const pref = prefs.get(recipient.user_id);
      if (!pref) {
        // Default: email_enabled=true
        result.push(recipient);
        continue;
      }
      if (pref.email_enabled === false) continue;
      if (!meetsSeverity(severity, pref.minimum_severity ?? "info")) continue;
      result.push(recipient);
    }

    return result;
  }

  /** Load preferences for multiple users, keyed by user_id. */
  private async loadPreferences(
    userIds: string[],
    orgId: string,
    category: string,
  ): Promise<Map<string, PreferenceRow>> {
    const { data } = (await this.db
      .from("notification_preferences")
      .select("user_id, in_app_enabled, email_enabled, minimum_severity")
      .eq("org_id", orgId)
      .eq("category", category)
      .in("user_id", userIds)) as { data: PreferenceRow[] | null };

    const map = new Map<string, PreferenceRow>();
    for (const row of data ?? []) {
      map.set(row.user_id, row);
    }
    return map;
  }
}

/** Check if event severity meets the minimum threshold. */
function meetsSeverity(eventSeverity: string, minimum: string): boolean {
  const eventLevel = SEVERITY_ORDER[eventSeverity] ?? 0;
  const minLevel = SEVERITY_ORDER[minimum] ?? 0;
  return eventLevel >= minLevel;
}
