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

export function ExcelFilesLoader() {
  const [exports, setExports] = useState<ExcelFileEntry[] | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/excel-files");
        if (res.ok) {
          setExports(await res.json());
        } else {
          setExports([]);
        }
      } catch {
        setExports([]);
      }
    })();
  }, []);

  if (exports === null) {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-32 rounded-xl border border-border animate-pulse bg-muted/30" />
        ))}
      </div>
    );
  }

  return <ExcelFilesClient exports={exports} />;
}
