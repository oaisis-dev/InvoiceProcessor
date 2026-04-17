"use client";

import { useState, useCallback } from "react";
import { Upload, Check, FileSpreadsheet, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface MappedField {
  field_key: string;
  display_name: string;
  value_type_code: string;
  matched: boolean;
}

interface ImportResult {
  success: boolean;
  fields: MappedField[];
  total: number;
  matched: number;
}

interface TemplateImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

export function TemplateImportDialog({
  open,
  onOpenChange,
  onSuccess,
}: TemplateImportDialogProps) {
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const selected = e.target.files?.[0] ?? null;
      setFile(selected);
      setResult(null);
    },
    [],
  );

  const handleUpload = useCallback(async () => {
    if (!file) return;
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/settings/import-template", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Failed to import template");
        return;
      }
      setResult(data as ImportResult);
      toast.success(
        `Template imported: ${data.matched}/${data.total} fields auto-matched`,
      );
      onSuccess?.();
    } catch {
      toast.error("Failed to upload template");
    } finally {
      setUploading(false);
    }
  }, [file, onSuccess]);

  const handleClose = () => {
    setFile(null);
    setResult(null);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import Excel Template</DialogTitle>
          <DialogDescription>
            Upload an existing Excel file to use its column headers as your
            export format. Future exports will match this structure.
          </DialogDescription>
        </DialogHeader>

        {!result ? (
          <div className="flex flex-col gap-4">
            {/* File dropzone */}
            <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-border p-8 hover:bg-muted/30 transition-colors cursor-pointer">
              <FileSpreadsheet className="size-10 text-muted-foreground/50 mb-3" />
              <p className="text-sm font-medium text-foreground">
                {file ? file.name : "Click to select an Excel file"}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                .xlsx or .xls files supported
              </p>
              <input
                type="file"
                accept=".xlsx,.xls"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>

            <Button
              onClick={handleUpload}
              disabled={!file || uploading}
              className="w-full"
            >
              {uploading ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Parsing...
                </>
              ) : (
                <>
                  <Upload className="size-4" />
                  Import Template
                </>
              )}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950">
              <p className="text-sm font-medium text-emerald-700 dark:text-emerald-300">
                Successfully imported {result.total} columns ({result.matched}{" "}
                auto-matched)
              </p>
            </div>

            <div className="max-h-[300px] overflow-y-auto rounded-lg border border-border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/50">
                    <th className="px-3 py-2 text-left font-medium text-muted-foreground">
                      Column
                    </th>
                    <th className="px-3 py-2 text-left font-medium text-muted-foreground">
                      Type
                    </th>
                    <th className="px-3 py-2 text-left font-medium text-muted-foreground">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {result.fields.map((field) => (
                    <tr
                      key={field.field_key}
                      className="border-b border-border/50"
                    >
                      <td className="px-3 py-2 font-medium">
                        {field.display_name}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {field.value_type_code}
                      </td>
                      <td className="px-3 py-2">
                        {field.matched ? (
                          <span className="inline-flex items-center gap-1 text-emerald-600 text-xs">
                            <Check className="size-3" />
                            Matched
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            Custom
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <Button onClick={handleClose} variant="outline">
              Done
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
