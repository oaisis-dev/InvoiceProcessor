/** Repository for notification_deliveries table — tracks email delivery status. */

import { SupabaseClientManager } from "@invoiceprocessor/shared";

const TABLE = "notification_deliveries";

export class DeliveryRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  /** Insert a delivery record. Returns the delivery ID. */
  async insert(params: {
    userNotificationId?: string | null;
    adminNotificationId?: string | null;
    channel?: string;
    provider: string;
    status?: string;
  }): Promise<string> {
    const row: Record<string, unknown> = {
      channel: params.channel ?? "email",
      provider: params.provider,
      status: params.status ?? "pending",
    };
    if (params.userNotificationId) {
      row.user_notification_id = params.userNotificationId;
    }
    if (params.adminNotificationId) {
      row.admin_notification_id = params.adminNotificationId;
    }

    const { data, error } = await this.db.client
      .from(TABLE)
      .insert(row)
      .select("id")
      .single();
    if (error) throw error;
    return data.id as string;
  }

  /** Mark delivery as sent with provider message ID. */
  async markSent(
    deliveryId: string,
    providerMessageId: string | null,
  ): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .update({
        status: "sent",
        provider_message_id: providerMessageId,
        sent_at: "now()",
      })
      .eq("id", deliveryId);
    if (error) throw error;
  }

  /** Mark delivery as failed and increment retry count. */
  async markFailed(deliveryId: string, errorMessage: string): Promise<void> {
    const { error: updateError } = await this.db.client
      .from(TABLE)
      .update({
        status: "failed",
        error_message: errorMessage.slice(0, 500),
      })
      .eq("id", deliveryId);
    if (updateError) throw updateError;

    // Increment retry_count separately
    const { error: rpcError } = await this.db.client.rpc(
      "increment_delivery_retry_count",
      { p_delivery_id: deliveryId },
    );
    if (rpcError) throw rpcError;
  }

  /**
   * Find failed deliveries eligible for retry.
   * Returns deliveries with status='failed', retry_count < maxRetries,
   * and created within the last maxAgeHours.
   */
  async listRetriable(options: {
    maxRetries?: number;
    maxAgeHours?: number;
    limit?: number;
  } = {}): Promise<Record<string, unknown>[]> {
    const { maxRetries = 3, maxAgeHours = 1, limit = 50 } = options;
    const cutoff = new Date(
      Date.now() - maxAgeHours * 60 * 60 * 1000,
    ).toISOString();

    const { data, error } = await this.db.client
      .from(TABLE)
      .select(
        "id, user_notification_id, admin_notification_id, channel, provider, retry_count",
      )
      .eq("status", "failed")
      .lt("retry_count", maxRetries)
      .gte("created_at", cutoff)
      .order("created_at", { ascending: true })
      .limit(limit);
    if (error) throw error;
    return data ?? [];
  }

  /** Reset a failed delivery to pending for retry. */
  async resetForRetry(deliveryId: string): Promise<void> {
    const { error } = await this.db.client
      .from(TABLE)
      .update({ status: "pending", error_message: null })
      .eq("id", deliveryId);
    if (error) throw error;
  }
}
