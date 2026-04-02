/** Repository for notification_preferences table. */

import { SupabaseClientManager } from "@invoiceprocessor/shared";

const TABLE = "notification_preferences";

export class NotificationPreferenceRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  /** Get all notification preferences for a user in an org. */
  async getForUser(
    userId: string,
    orgId: string,
  ): Promise<Record<string, unknown>[]> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("user_id", userId)
      .eq("org_id", orgId);
    if (error) throw error;
    return data ?? [];
  }

  /** Create or update a preference row. */
  async upsert(
    userId: string,
    orgId: string,
    category: string,
    options: {
      inAppEnabled?: boolean | null;
      emailEnabled?: boolean | null;
      minimumSeverity?: string | null;
    } = {},
  ): Promise<Record<string, unknown>> {
    const row: Record<string, unknown> = {
      user_id: userId,
      org_id: orgId,
      category,
    };
    if (options.inAppEnabled != null) row.in_app_enabled = options.inAppEnabled;
    if (options.emailEnabled != null) row.email_enabled = options.emailEnabled;
    if (options.minimumSeverity != null)
      row.minimum_severity = options.minimumSeverity;

    const { data, error } = await this.db.client
      .from(TABLE)
      .upsert(row, { onConflict: "user_id,org_id,category" })
      .select();
    if (error) throw error;
    return (data ?? [])[0] ?? row;
  }
}
