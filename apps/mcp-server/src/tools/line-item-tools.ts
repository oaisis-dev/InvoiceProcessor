/** Line item tools -- save/get line items for an invoice. */

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  LineItemRepository,
  type SupabaseClientManager,
} from "@invoiceprocessor/shared";
import { jsonResponse } from "./_helpers.js";

export function registerLineItemTools(
  server: McpServer,
  db: SupabaseClientManager,
): void {
  const repo = new LineItemRepository(db);

  server.tool(
    "save_line_items",
    "Atomic upsert of line items for an invoice (delete existing + insert new).",
    {
      invoice_id: z.string(),
      items: z.array(z.record(z.unknown())),
    },
    async ({ invoice_id, items }) => {
      const count = await repo.bulkUpsert(invoice_id, items);
      return jsonResponse({ status: "ok", invoice_id, count });
    },
  );

  server.tool(
    "has_classified_items",
    "Check if line items already have categories assigned (idempotency guard).",
    { invoice_id: z.string() },
    async ({ invoice_id }) => {
      const result = await repo.hasClassifiedItems(invoice_id);
      return jsonResponse({ has_classified: result });
    },
  );

  server.tool(
    "get_line_items",
    "Get all line items for an invoice, ordered by sort_order.",
    { invoice_id: z.string() },
    async ({ invoice_id }) => {
      const items = await repo.getByInvoiceId(invoice_id);
      return jsonResponse(items);
    },
  );
}
