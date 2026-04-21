/**
 * Generate multiple XLSX files grouped by a field, bundled into a ZIP.
 * Uses the existing generateSelectedInvoicesXlsx for each group.
 */

import type { ExportPayload } from "./prepare-export";
import { generateSelectedInvoicesXlsx } from "./generate-selected-xlsx";

export type GroupByField = "vendor" | "category" | "date";

interface GroupedExportResult {
  zipBuffer: Buffer;
  groups: { name: string; invoiceCount: number }[];
}

function getGroupKey(
  invoice: ExportPayload["invoices"][number],
  groupBy: GroupByField,
): string {
  switch (groupBy) {
    case "vendor":
      return (invoice.vendor_name as string) ?? "Unknown Vendor";
    case "date": {
      const date = invoice.invoice_date as string | null;
      if (!date) return "No Date";
      return date.slice(0, 7); // YYYY-MM
    }
    case "category":
      return "All";
    default:
      return "All";
  }
}

function sanitizeFilename(name: string): string {
  return name.replace(/[/\\?%*:|"<>]/g, "_").slice(0, 100);
}

export async function generateGroupedXlsx(
  payload: ExportPayload,
  groupBy: GroupByField,
): Promise<GroupedExportResult> {
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();

  // Group invoices by key
  const groups = new Map<string, Set<string>>();
  for (const invoice of payload.invoices) {
    const key = getGroupKey(invoice, groupBy);
    const ids = groups.get(key) ?? new Set();
    ids.add(invoice.invoice_number as string ?? invoice.id as string);
    groups.set(key, ids);
  }

  // Build invoice_number → id mapping
  const invoiceIdByNumber = new Map<string, string>();
  for (const inv of payload.invoices) {
    const num = (inv.invoice_number as string) ?? (inv.id as string);
    invoiceIdByNumber.set(num, inv.id as string);
  }

  const groupMeta: { name: string; invoiceCount: number }[] = [];

  for (const [groupName, invoiceNumbers] of groups) {
    // Filter rows for this group
    const groupInvoiceIds = new Set(
      [...invoiceNumbers].map((n) => invoiceIdByNumber.get(n) ?? n),
    );
    const groupRows = payload.rows.filter((row) =>
      groupInvoiceIds.has(row.invoiceId),
    );
    const groupLineItems = payload.lineItems.filter((li) =>
      groupInvoiceIds.has(li.invoice_id as string),
    );
    const groupInvoices = payload.invoices.filter((inv) =>
      groupInvoiceIds.has(inv.id as string),
    );

    const xlsxBuffer = await generateSelectedInvoicesXlsx(
      payload.columns,
      groupRows,
      { invoices: groupInvoices, lineItems: groupLineItems },
    );

    const filename = `${sanitizeFilename(groupName)}.xlsx`;
    zip.file(filename, xlsxBuffer);

    groupMeta.push({
      name: groupName,
      invoiceCount: groupInvoiceIds.size,
    });
  }

  const zipBuffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });

  return {
    zipBuffer: zipBuffer as Buffer,
    groups: groupMeta.sort((a, b) => a.name.localeCompare(b.name)),
  };
}
