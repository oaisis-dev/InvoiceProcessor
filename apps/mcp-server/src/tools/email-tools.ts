/** Email ingestion tools -- track email intake and attachment processing. */

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  EmailIngestionRepository,
  type SupabaseClientManager,
  type EmailIngestionStatus,
  type EmailAttachmentStatus,
} from "@invoiceprocessor/shared";
import { jsonResponse } from "./_helpers.js";

export function registerEmailTools(
  server: McpServer,
  db: SupabaseClientManager,
): void {
  const repo = new EmailIngestionRepository(db);

  server.tool(
    "check_email_exists",
    "Check if an email with this Message-ID has already been ingested.",
    {
      org_id: z.string(),
      location_id: z.string(),
      message_id: z.string(),
    },
    async ({ org_id, location_id, message_id }) => {
      const exists = await repo.messageIdExists(org_id, location_id, message_id);
      return jsonResponse({ exists });
    },
  );

  server.tool(
    "create_email_ingestion",
    "Create a new email ingestion record.",
    {
      ingestion_id: z.string(),
      org_id: z.string(),
      location_id: z.string(),
      message_id: z.string(),
      from_email: z.string(),
      subject: z.string(),
      attachment_count: z.number(),
    },
    async ({ ingestion_id, org_id, location_id, message_id, from_email, subject, attachment_count }) => {
      const resultId = await repo.createIngestion(
        ingestion_id,
        org_id,
        location_id,
        message_id,
        from_email,
        subject,
        attachment_count,
      );
      return jsonResponse({ status: "ok", ingestion_id: resultId });
    },
  );

  server.tool(
    "update_ingestion_status",
    "Update the status of an email ingestion (received, processing, completed, failed).",
    {
      ingestion_id: z.string(),
      status: z.string(),
      error_message: z.string().nullish(),
    },
    async ({ ingestion_id, status, error_message }) => {
      await repo.updateStatus(
        ingestion_id,
        status as EmailIngestionStatus,
        error_message ?? undefined,
      );
      return jsonResponse({ status: "ok", ingestion_id });
    },
  );

  server.tool(
    "create_email_attachment",
    "Create a new email attachment record linked to an ingestion.",
    {
      attachment_id: z.string(),
      ingestion_id: z.string(),
      filename: z.string(),
      invoice_id: z.string().nullish(),
      stored_path: z.string().nullish(),
    },
    async ({ attachment_id, ingestion_id, filename, invoice_id, stored_path }) => {
      const resultId = await repo.createAttachment(
        attachment_id,
        ingestion_id,
        filename,
        invoice_id ?? undefined,
        stored_path ?? undefined,
      );
      return jsonResponse({ status: "ok", attachment_id: resultId });
    },
  );

  server.tool(
    "update_attachment_status",
    "Update the status of an email attachment (pending, uploaded, processed, failed).",
    {
      attachment_id: z.string(),
      status: z.string(),
      invoice_id: z.string().nullish(),
      stored_path: z.string().nullish(),
      error_message: z.string().nullish(),
    },
    async ({ attachment_id, status, invoice_id, stored_path, error_message }) => {
      await repo.updateAttachmentStatus(
        attachment_id,
        status as EmailAttachmentStatus,
        invoice_id ?? undefined,
        stored_path ?? undefined,
        error_message ?? undefined,
      );
      return jsonResponse({ status: "ok", attachment_id });
    },
  );
}
