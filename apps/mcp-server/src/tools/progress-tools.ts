/** Progress tracking tools -- update invoice processing stage and progress. */

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  InvoiceRepository,
  type SupabaseClientManager,
} from "@invoiceprocessor/shared";
import { jsonResponse } from "./_helpers.js";

export function registerProgressTools(
  server: McpServer,
  db: SupabaseClientManager,
): void {
  const repo = new InvoiceRepository(db);

  server.tool(
    "update_progress",
    "Update the processing stage and progress percentage for an invoice.",
    {
      invoice_id: z.string(),
      stage: z.string(),
      progress: z.number(),
    },
    async ({ invoice_id, stage, progress }) => {
      await Promise.all([
        repo.updateProcessingStage(invoice_id, stage),
        repo.updateProgress(invoice_id, progress),
      ]);
      return jsonResponse({ status: "ok", invoice_id, stage, progress: String(progress) });
    },
  );

  server.tool(
    "update_invoice_status",
    "Update the status of an invoice (e.g., processing, ready_for_review, failed).",
    {
      invoice_id: z.string(),
      status: z.string(),
      error_message: z.string().nullish(),
    },
    async ({ invoice_id, status, error_message }) => {
      await repo.updateStatus(invoice_id, status, error_message ?? undefined);
      return jsonResponse({ status: "ok", invoice_id, new_status: status });
    },
  );

  server.tool(
    "update_invoice_metadata",
    "Merge key-value updates into the invoice's metadata JSONB column.",
    {
      invoice_id: z.string(),
      updates: z.record(z.unknown()),
    },
    async ({ invoice_id, updates }) => {
      await repo.updateMetadata(invoice_id, updates);
      return jsonResponse({ status: "ok", invoice_id });
    },
  );

  server.tool(
    "store_raw_text",
    "Store OCR raw text and confidence score for an invoice.",
    {
      invoice_id: z.string(),
      raw_text: z.string(),
      confidence: z.number(),
    },
    async ({ invoice_id, raw_text, confidence }) => {
      await repo.storeRawText(invoice_id, raw_text, confidence);
      return jsonResponse({ status: "ok", invoice_id });
    },
  );
}
