/** Invoice data tools -- get, save results, query. */

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  InvoiceRepository,
  type SupabaseClientManager,
} from "@invoiceprocessor/shared";
import { jsonResponse, stripBinaryFields } from "./_helpers.js";

export function registerInvoiceTools(
  server: McpServer,
  db: SupabaseClientManager,
): void {
  const repo = new InvoiceRepository(db);

  server.tool(
    "get_invoice",
    "Get invoice by ID. Returns all invoice fields or an error.",
    { invoice_id: z.string() },
    async ({ invoice_id }) => {
      const record = await repo.getById(invoice_id);
      if (!record) {
        return jsonResponse({ error: `Invoice ${invoice_id} not found` });
      }
      return jsonResponse(stripBinaryFields({ ...record }));
    },
  );

  server.tool(
    "save_invoice_result",
    "Save extraction results and update invoice status.",
    {
      invoice_id: z.string(),
      status: z.string(),
      vendor_name: z.string().nullish(),
      invoice_number: z.string().nullish(),
      invoice_date: z.string().nullish(),
      total_amount: z.number().nullish(),
      metadata: z.record(z.unknown()).nullish(),
      error_message: z.string().nullish(),
    },
    async ({ invoice_id, status, vendor_name, invoice_number, invoice_date, total_amount, metadata, error_message }) => {
      if (metadata) {
        await repo.storeExtractionResults(
          invoice_id,
          metadata as Record<string, unknown>,
          vendor_name ?? null,
          invoice_number ?? null,
          invoice_date ?? null,
          total_amount ?? null,
        );
      }
      await repo.updateStatus(invoice_id, status, error_message ?? undefined);
      await repo.setProcessedAt(invoice_id);
      return jsonResponse({ status: "ok", invoice_id });
    },
  );

  server.tool(
    "create_invoice",
    "Create a new invoice record (used by email intake and file upload).",
    {
      invoice_id: z.string(),
      org_id: z.string(),
      original_filename: z.string(),
      stored_path: z.string(),
      source: z.string(),
      status: z.string().default("queued"),
      location_id: z.string().nullish(),
      file_hash: z.string().nullish(),
    },
    async ({ invoice_id, org_id, original_filename, stored_path, source, status, location_id, file_hash }) => {
      await repo.insert({
        invoiceId: invoice_id,
        orgId: org_id,
        originalFilename: original_filename,
        storedPath: stored_path,
        source,
        status,
        locationId: location_id ?? undefined,
        fileHash: file_hash ?? undefined,
      });
      return jsonResponse({ status: "ok", invoice_id });
    },
  );

  server.tool(
    "find_recent_by_file_hash",
    "Find a recent invoice with the same file hash (dedup check for email intake). Returns {match_id: 'inv-xxx'} or {match_id: null}.",
    {
      org_id: z.string(),
      location_id: z.string(),
      file_hash: z.string(),
      uploaded_after: z.string(),
    },
    async ({ org_id, location_id, file_hash, uploaded_after }) => {
      const matchId = await repo.findRecentByFileHash(org_id, location_id, file_hash, uploaded_after);
      return jsonResponse({ match_id: matchId });
    },
  );

  server.tool(
    "update_total_mismatch_flag",
    "Flag an invoice where line item totals don't add up to the header total.",
    {
      invoice_id: z.string(),
      has_mismatch: z.boolean(),
    },
    async ({ invoice_id, has_mismatch }) => {
      await repo.updateHasTotalMismatch(invoice_id, has_mismatch);
      return jsonResponse({ status: "ok", invoice_id });
    },
  );

  server.tool(
    "update_non_invoice_flag",
    "Flag a document as not being an invoice (e.g., a credit memo, packing slip).",
    {
      invoice_id: z.string(),
      is_non_invoice: z.boolean(),
    },
    async ({ invoice_id, is_non_invoice }) => {
      await repo.updateNonInvoiceFlag(invoice_id, is_non_invoice);
      return jsonResponse({ status: "ok", invoice_id });
    },
  );

  server.tool(
    "get_duplicate_group",
    "Get all invoices in a duplicate group (for UI review).",
    { group_id: z.string() },
    async ({ group_id }) => {
      const results = await repo.getDuplicateGroup(group_id);
      return jsonResponse(results);
    },
  );

  server.tool(
    "query_invoices",
    "Query invoices by org, optionally filtered by status and vendor.",
    {
      org_id: z.string(),
      status: z.string().nullish(),
      vendor_name: z.string().nullish(),
      limit: z.number().default(50),
    },
    async ({ org_id, status, vendor_name, limit }) => {
      let query = db.client
        .from("invoices")
        .select(
          "id, org_id, status, vendor_name, invoice_number, invoice_date, total_amount, source, uploaded_at, processed_at",
        )
        .eq("org_id", org_id);
      if (status) {
        query = query.eq("status", status);
      }
      if (vendor_name) {
        query = query.ilike("vendor_name", `%${vendor_name}%`);
      }
      query = query.order("uploaded_at", { ascending: false }).limit(limit);
      const { data, error } = await query;
      if (error) throw error;
      return jsonResponse(data ?? []);
    },
  );
}
