"use client";

import { useState } from "react";
import Link from "next/link";
import { Upload, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TemplateImportDialog } from "@/components/settings/template-import-dialog";
import { ExcelFilesLoader } from "./excel-files-loader";

export default function ExcelFilesPage() {
  const [importOpen, setImportOpen] = useState(false);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            Excel Files
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Browse and manage your exported invoice spreadsheets
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 cursor-pointer"
            onClick={() => setImportOpen(true)}
          >
            <Upload className="size-3.5" />
            Upload Template
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 cursor-pointer"
            asChild
          >
            <Link href="/settings/data-model" prefetch>
              <Pencil className="size-3.5" />
              Edit Template
            </Link>
          </Button>
        </div>
      </div>

      <ExcelFilesLoader />

      <TemplateImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
      />
    </div>
  );
}
