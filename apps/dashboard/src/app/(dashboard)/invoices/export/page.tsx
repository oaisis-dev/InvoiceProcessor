/**
 * /invoices/export?ids=...
 *
 * Preview-first export flow. This server component normalizes the `ids`
 * query param and hands the list to the client component which fetches
 * /api/invoices/export-selected in preview mode.
 */

import { ExportPageRoot } from "./export-page-root";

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
  return <ExportPageRoot initialIds={ids} />;
}
