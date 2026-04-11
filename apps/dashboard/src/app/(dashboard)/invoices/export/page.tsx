/**
 * /invoices/export?ids=...
 *
 * Preview-first export flow. This server component does almost nothing —
 * it just normalizes the `ids` query param (supports both `?ids=a,b,c` and
 * repeated `?ids=a&ids=b`) and hands the list to the client component,
 * which fetches /api/invoices/export-selected in preview mode.
 *
 * All validation, column resolution, warnings, and cell formatting happen
 * in prepareExportData() inside the POST route, so the server component
 * does NOT need auth or DB access.
 */

import { ExportPageClient } from "./export-page-client";

function parseIds(raw: string | string[] | undefined): string[] {
  if (raw == null) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  const out = new Set<string>();
  for (const entry of list) {
    for (const piece of entry.split(",")) {
      const trimmed = piece.trim();
      if (trimmed.length > 0) out.add(trimmed);
    }
  }
  return Array.from(out);
}

export default async function ExportInvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const ids = parseIds(params.ids);
  return <ExportPageClient initialIds={ids} />;
}
