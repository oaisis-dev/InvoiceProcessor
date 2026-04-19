"use client";

import { useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { ExportPageRoot } from "./export-page-root";

function parseIds(raw: string | null): string[] {
  if (!raw) return [];
  const out = new Set<string>();
  for (const piece of raw.split(",")) {
    const trimmed = piece.trim();
    if (trimmed.length > 0) out.add(trimmed);
  }
  return Array.from(out);
}

export default function ExportInvoicesPage() {
  const searchParams = useSearchParams();
  const ids = useMemo(() => parseIds(searchParams.get("ids")), [searchParams]);

  return <ExportPageRoot initialIds={ids} />;
}
