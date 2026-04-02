/** Duplicate detection tools -- find duplicates and advisory locking. */

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  InvoiceRepository,
  type SupabaseClientManager,
} from "@invoiceprocessor/shared";
import { jsonResponse, stripBinaryFields } from "./_helpers.js";

export function registerDuplicateTools(
  server: McpServer,
  db: SupabaseClientManager,
): void {
  const repo = new InvoiceRepository(db);

  server.tool(
    "find_duplicates",
    "Find invoices with matching org + vendor + invoice number (case-insensitive). Returns list of matching invoice records, excluding the given invoice ID.",
    {
      org_id: z.string(),
      vendor_name: z.string(),
      invoice_number: z.string(),
      exclude_id: z.string(),
    },
    async ({ org_id, vendor_name, invoice_number, exclude_id }) => {
      const records = await repo.findDuplicates(org_id, vendor_name, invoice_number, exclude_id);
      const results = records.map((r) => stripBinaryFields({ ...r }));
      return jsonResponse(results);
    },
  );

  server.tool(
    "update_duplicate_status",
    "Update the duplicate detection status for an invoice.",
    {
      invoice_id: z.string(),
      duplicate_status: z.string(),
      duplicate_of: z.string().nullish(),
      duplicate_group_id: z.string().nullish(),
    },
    async ({ invoice_id, duplicate_status, duplicate_of, duplicate_group_id }) => {
      await repo.updateDuplicateStatus(
        invoice_id,
        duplicate_status,
        duplicate_of ?? undefined,
        duplicate_group_id ?? undefined,
      );
      return jsonResponse({ status: "ok", invoice_id });
    },
  );

  server.tool(
    "advisory_lock",
    "Acquire a Postgres advisory lock for dedup serialization.",
    { key: z.number() },
    async ({ key }) => {
      await repo.advisoryLock(key);
      return jsonResponse({ status: "locked", key: String(key) });
    },
  );

  server.tool(
    "advisory_unlock",
    "Release a Postgres advisory lock.",
    { key: z.number() },
    async ({ key }) => {
      await repo.advisoryUnlock(key);
      return jsonResponse({ status: "unlocked", key: String(key) });
    },
  );
}
