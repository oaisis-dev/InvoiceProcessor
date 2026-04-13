import type { SupabaseClientManager } from "../../db.js";
import { EmailAttachmentStatus, EmailIngestionStatus } from "../../enums.js";

const INGESTION_TABLE = "email_ingestions";
const ATTACHMENT_TABLE = "email_attachments";

export class EmailIngestionRepository {
  constructor(private readonly db: SupabaseClientManager) {}

  async getIngestionByMessageId(
    orgId: string,
    locationId: string,
    messageId: string,
  ): Promise<Record<string, unknown> | null> {
    const { data, error } = await this.db.client
      .from(INGESTION_TABLE)
      .select("id, status, mark_read_status")
      .eq("org_id", orgId)
      .eq("location_id", locationId)
      .eq("message_id", messageId)
      .maybeSingle();
    if (error) throw error;
    return (data as Record<string, unknown>) ?? null;
  }

  async messageIdExists(
    orgId: string,
    locationId: string,
    messageId: string,
  ): Promise<boolean> {
    return (
      (await this.getIngestionByMessageId(orgId, locationId, messageId)) !==
      null
    );
  }

  async createIngestion(
    ingestionId: string,
    orgId: string,
    locationId: string,
    messageId: string,
    fromEmail: string,
    subject: string,
    attachmentCount: number,
  ): Promise<string> {
    const now = new Date().toISOString();
    const payload: Record<string, unknown> = {
      id: ingestionId,
      org_id: orgId,
      location_id: locationId,
      message_id: messageId,
      from_email: fromEmail,
      subject,
      status: EmailIngestionStatus.received,
      mark_read_status: "pending",
      attachment_count: attachmentCount,
      received_at: now,
    };
    const { error } = await this.db.client
      .from(INGESTION_TABLE)
      .insert(payload);
    if (error) throw error;
    return ingestionId;
  }

  async updateStatus(
    ingestionId: string,
    status: EmailIngestionStatus,
    errorMessage?: string | null,
  ): Promise<void> {
    const payload: Record<string, unknown> = { status };
    if (errorMessage != null) {
      payload.error_message = errorMessage;
    }
    if (status === EmailIngestionStatus.completed) {
      payload.processed_at = new Date().toISOString();
    }
    const { error } = await this.db.client
      .from(INGESTION_TABLE)
      .update(payload)
      .eq("id", ingestionId);
    if (error) throw error;
  }

  async recordMarkReadSuccess(ingestionId: string): Promise<void> {
    const timestamp = new Date().toISOString();
    const { error } = await this.db.client
      .from(INGESTION_TABLE)
      .update({
        mark_read_status: "completed",
        mark_read_error: null,
        marked_read_at: timestamp,
      })
      .eq("id", ingestionId);
    if (error) throw error;
  }

  async recordMarkReadFailure(
    ingestionId: string,
    errorMessage: string,
  ): Promise<void> {
    const { error } = await this.db.client
      .from(INGESTION_TABLE)
      .update({
        mark_read_status: "failed",
        mark_read_error: errorMessage.slice(0, 500),
        marked_read_at: null,
      })
      .eq("id", ingestionId);
    if (error) throw error;
  }

  async createAttachment(
    attachmentId: string,
    ingestionId: string,
    filename: string,
    invoiceId?: string | null,
    storedPath?: string | null,
    status: EmailAttachmentStatus = EmailAttachmentStatus.pending,
  ): Promise<string> {
    const payload: Record<string, unknown> = {
      id: attachmentId,
      email_ingestion_id: ingestionId,
      filename,
      status,
    };
    if (invoiceId != null) payload.invoice_id = invoiceId;
    if (storedPath != null) payload.stored_path = storedPath;
    const { error } = await this.db.client
      .from(ATTACHMENT_TABLE)
      .insert(payload);
    if (error) throw error;
    return attachmentId;
  }

  async updateAttachmentStatus(
    attachmentId: string,
    status: EmailAttachmentStatus,
    invoiceId?: string | null,
    storedPath?: string | null,
    errorMessage?: string | null,
  ): Promise<void> {
    const payload: Record<string, unknown> = { status };
    if (invoiceId != null) payload.invoice_id = invoiceId;
    if (storedPath != null) payload.stored_path = storedPath;
    if (errorMessage != null) payload.error_message = errorMessage;
    const { error } = await this.db.client
      .from(ATTACHMENT_TABLE)
      .update(payload)
      .eq("id", attachmentId);
    if (error) throw error;
  }
}
