/** Repository for user_notifications table. */

import { SupabaseClientManager } from "@invoiceprocessor/shared";

const TABLE = "user_notifications";

export class UserNotificationRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  /** Batch-insert notification rows (ON CONFLICT DO NOTHING via unique index). */
  async insertBatch(rows: Record<string, unknown>[]): Promise<void> {
    if (rows.length === 0) return;
    const { error } = await this.db.client
      .from(TABLE)
      .upsert(rows, {
        onConflict: "activity_event_id,recipient_user_id",
        ignoreDuplicates: true,
      });
    if (error) throw error;
  }

  /** Fetch a single notification by ID. */
  async getById(notificationId: string): Promise<Record<string, unknown> | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("id", notificationId)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  /** Find the notification ID for a given event + user pair. */
  async findIdByEventAndUser(
    eventId: string,
    userId: string,
  ): Promise<string | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("id")
      .eq("activity_event_id", eventId)
      .eq("recipient_user_id", userId)
      .maybeSingle();
    if (error) throw error;
    return (data as { id: string } | null)?.id ?? null;
  }

  /** Paginated list of notifications for a user (excluding dismissed). */
  async listForUser(
    userId: string,
    options: {
      category?: string | null;
      unreadOnly?: boolean;
      cursor?: string | null;
      limit?: number;
    } = {},
  ): Promise<Record<string, unknown>[]> {
    const { category, unreadOnly = false, cursor, limit = 20 } = options;

    let query = this.db.client
      .from(TABLE)
      .select("*")
      .eq("recipient_user_id", userId)
      .is("dismissed_at", null)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (category) query = query.eq("category", category);
    if (unreadOnly) query = query.eq("is_unread", true);
    if (cursor) query = query.lt("created_at", cursor);

    const { data, error } = await query;
    if (error) throw error;
    return data ?? [];
  }

  /** Count unread, non-dismissed notifications for a user. */
  async unreadCount(userId: string): Promise<number> {
    const { count, error } = await this.db.client
      .from(TABLE)
      .select("id", { count: "exact", head: true })
      .eq("recipient_user_id", userId)
      .eq("is_unread", true)
      .is("dismissed_at", null);
    if (error) throw error;
    return count ?? 0;
  }

  /** Mark specific notifications as read. */
  async markRead(userId: string, notificationIds: string[]): Promise<void> {
    if (notificationIds.length === 0) return;
    const { error } = await this.db.client
      .from(TABLE)
      .update({ is_unread: false, read_at: "now()" })
      .eq("recipient_user_id", userId)
      .in("id", notificationIds);
    if (error) throw error;
  }

  /** Mark all unread notifications as read for a user. */
  async markAllRead(userId: string): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .update({ is_unread: false, read_at: "now()" })
      .eq("recipient_user_id", userId)
      .eq("is_unread", true);
    if (error) throw error;
  }

  /** Dismiss specific notifications (soft delete). */
  async dismiss(userId: string, notificationIds: string[]): Promise<void> {
    if (notificationIds.length === 0) return;
    const { error } = await this.db.client
      .from(TABLE)
      .update({ dismissed_at: "now()" })
      .eq("recipient_user_id", userId)
      .in("id", notificationIds);
    if (error) throw error;
  }
}
