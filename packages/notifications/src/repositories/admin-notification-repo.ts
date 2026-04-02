/** Repository for admin_notifications table (platform admin inbox). */

import { SupabaseClientManager } from "@invoiceprocessor/shared";

const TABLE = "admin_notifications";

export class AdminNotificationRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  /** Batch-insert admin notification rows (ON CONFLICT DO NOTHING). */
  async insertBatch(rows: Record<string, unknown>[]): Promise<void> {
    if (rows.length === 0) return;
    const { error } = await this.db.client
      .from(TABLE)
      .upsert(rows, {
        onConflict: "activity_event_id,admin_id",
        ignoreDuplicates: true,
      });
    if (error) throw error;
  }

  /** Fetch a single admin notification by ID. */
  async getById(notificationId: string): Promise<Record<string, unknown> | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("*")
      .eq("id", notificationId)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  /** Find the notification ID for a given event + admin pair. */
  async findIdByEventAndAdmin(
    eventId: string,
    adminId: string,
  ): Promise<string | null> {
    const { data, error } = await this.db.client
      .from(TABLE)
      .select("id")
      .eq("activity_event_id", eventId)
      .eq("admin_id", adminId)
      .maybeSingle();
    if (error) throw error;
    return (data as { id: string } | null)?.id ?? null;
  }

  /** Paginated list of notifications for a platform admin. */
  async listForAdmin(
    adminId: string,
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
      .eq("admin_id", adminId)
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

  /** Count unread, non-dismissed notifications for an admin. */
  async unreadCount(adminId: string): Promise<number> {
    const { count, error } = await this.db.client
      .from(TABLE)
      .select("id", { count: "exact", head: true })
      .eq("admin_id", adminId)
      .eq("is_unread", true)
      .is("dismissed_at", null);
    if (error) throw error;
    return count ?? 0;
  }

  /** Mark specific admin notifications as read. */
  async markRead(adminId: string, notificationIds: string[]): Promise<void> {
    if (notificationIds.length === 0) return;
    const { error } = await this.db.client
      .from(TABLE)
      .update({ is_unread: false, read_at: "now()" })
      .eq("admin_id", adminId)
      .in("id", notificationIds);
    if (error) throw error;
  }

  /** Mark all unread admin notifications as read. */
  async markAllRead(adminId: string): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .update({ is_unread: false, read_at: "now()" })
      .eq("admin_id", adminId)
      .eq("is_unread", true);
    if (error) throw error;
  }

  /** Dismiss specific admin notifications. */
  async dismiss(adminId: string, notificationIds: string[]): Promise<void> {
    if (notificationIds.length === 0) return;
    const { error } = await this.db.client
      .from(TABLE)
      .update({ dismissed_at: "now()" })
      .eq("admin_id", adminId)
      .in("id", notificationIds);
    if (error) throw error;
  }
}
