"use client";

import { useEffect, useState } from "react";
import { ExcelFilesClient } from "./excel-files-client";

interface ExcelFileEntry {
  id: string;
  filename: string;
  invoice_count: number;
  total_amount: number | null;
  file_size: number | null;
  created_at: string;
  invoice_ids: string[];
}

interface InvoiceDetail {
  id: string;
  vendor_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  total_amount: number | null;
  status: string;
  original_filename: string;
}

interface LoaderState {
  entries: ExcelFileEntry[];
  invoiceMap: Record<string, InvoiceDetail>;
}

export function ExcelFilesLoader() {
  const [data, setData] = useState<LoaderState | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/excel-files");
        if (res.ok) {
          const json = await res.json();
          // Support both old (array) and new ({ entries, invoiceMap }) response shapes
          if (Array.isArray(json)) {
            setData({ entries: json, invoiceMap: {} });
          } else {
            setData(json as LoaderState);
          }
        } else {
          setData({ entries: [], invoiceMap: {} });
        }
      } catch {
        setData({ entries: [], invoiceMap: {} });
      }
    })();
  }, []);

  if (data === null) {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-32 rounded-xl border border-border animate-pulse bg-muted/30" />
        ))}
      </div>
    );
  }

  return <ExcelFilesClient exports={data.entries} invoiceMap={data.invoiceMap} />;
}
