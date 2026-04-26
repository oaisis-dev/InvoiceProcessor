"use client";

import { useState, useCallback, useEffect } from "react";
import { Upload, Check, FileSpreadsheet, Loader2, Trash2 } from "lucide-react";
import { toast } from "@/lib/toast";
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

interface TemplateHistoryEntry {
  id: string;
  filename: string;
  uploadedAt: string;
  totalFields: number;
  matchedFields: number;
  fieldNames: string[];
}

interface TemplateImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

const HISTORY_KEY = "template-import-history";

function loadHistory(): TemplateHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveHistory(entries: TemplateHistoryEntry[]) {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(entries.slice(0, 20)));
}

export function TemplateImportDialog({
  open,
  onOpenChange,
  onSuccess,
}: TemplateImportDialogProps) {
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [history, setHistory] = useState<TemplateHistoryEntry[]>([]);

  useEffect(() => {
    if (!open) return;
    const local = loadHistory();
    if (local.length > 0) {
      setHistory(local);
      return;
    }
    // Seed history from DB if localStorage is empty (first time with new code)
    void (async () => {
      try {
        const res = await fetch("/api/settings/data-model/fields");
        if (!res.ok) return;
        const fields = await res.json();
        if (Array.isArray(fields) && fields.length > 0) {
          const entry: TemplateHistoryEntry = {
            id: "seeded",
            filename: "Custom Template",
            uploadedAt: new Date().toISOString(),
            totalFields: fields.length,
            matchedFields: fields.filter((f: { source_system_field_id?: string | null }) => f.source_system_field_id).length,
            fieldNames: fields.map((f: { display_name: string }) => f.display_name),
          };
          saveHistory([entry]);
          setHistory([entry]);
        }
      } catch {
        // ignore
      }
    })();
  }, [open]);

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
      const importResult = data as ImportResult;
      setResult(importResult);
      toast.success(
        `Template imported: ${data.matched}/${data.total} fields auto-matched`,
      );

      const entry: TemplateHistoryEntry = {
        id: Date.now().toString(),
        filename: file.name,
        uploadedAt: new Date().toISOString(),
        totalFields: importResult.total,
        matchedFields: importResult.matched,
        fieldNames: importResult.fields.map((f) => f.display_name),
      };
      const updated = [entry, ...loadHistory()];
      saveHistory(updated);
      setHistory(updated);

      onSuccess?.();
    } catch {
      toast.error("Failed to upload template");
    } finally {
      setUploading(false);
    }
  }, [file, onSuccess]);

  const handleDeleteHistory = useCallback((id: string) => {
    const updated = loadHistory().filter((e) => e.id !== id);
    saveHistory(updated);
    setHistory(updated);
  }, []);

  const handleClose = () => {
    setFile(null);
    setResult(null);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-md p-0 overflow-hidden">
        <div className="px-6 pt-6 pb-4">
          <DialogHeader>
            <DialogTitle className="text-lg">Import Excel Template</DialogTitle>
            <DialogDescription className="text-sm mt-1">
              Upload an Excel file to use its column headers as your export format.
            </DialogDescription>
          </DialogHeader>
        </div>

        {/* Upload section */}
        {!result ? (
          <div className="px-6 pb-4 flex flex-col gap-4">
            <label className="group flex flex-col items-center justify-center rounded-lg border border-dashed border-border/60 bg-muted/20 py-10 px-6 hover:border-[var(--primary)] hover:bg-[var(--primary-05)] transition-all cursor-pointer">
              <div className="flex size-12 items-center justify-center rounded-full bg-emerald-500/10 mb-3 group-hover:bg-[var(--primary-10)] transition-colors">
                <FileSpreadsheet className="size-6 text-emerald-600 group-hover:text-[var(--primary)]" />
              </div>
              {file ? (
                <>
                  <p className="text-sm font-semibold text-foreground">{file.name}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {(file.size / 1024).toFixed(0)} KB · Click to change
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm font-medium text-foreground">
                    Drop your Excel file here or click to browse
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    .xlsx or .xls up to 10 MB
                  </p>
                </>
              )}
              <input
                type="file"
                accept=".xlsx,.xls"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>

            <Button onClick={handleUpload} disabled={!file || uploading} className="w-full h-10">
              {uploading ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Parsing columns...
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
          <div className="px-6 pb-4 flex flex-col gap-4">
            <div className="rounded-lg bg-emerald-500/10 p-3">
              <p className="text-sm font-medium text-emerald-700 dark:text-emerald-300">
                Imported {result.total} columns · {result.matched} auto-matched
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {result.fields.map((field) => (
                <span
                  key={field.field_key}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
                    field.matched
                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {field.matched && <Check className="size-3" />}
                  {field.display_name}
                </span>
              ))}
            </div>

            <Button onClick={handleClose} variant="outline" className="w-full">
              Done
            </Button>
          </div>
        )}

        {/* Upload history — always visible below */}
        {history.length > 0 && (
          <div className="border-t border-border">
            <p className="px-6 py-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Upload History
            </p>
            <div className="max-h-[200px] overflow-y-auto">
              {history.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center gap-3 px-6 py-2.5 border-t border-border/20 hover:bg-muted/20"
                >
                  <FileSpreadsheet className="size-4 shrink-0 text-emerald-600" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium text-foreground truncate">
                      {entry.filename}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {new Date(entry.uploadedAt).toLocaleDateString()} · {entry.totalFields} cols · {entry.matchedFields} matched
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteHistory(entry.id)}
                    className="shrink-0 p-1 text-muted-foreground hover:text-destructive transition-colors"
                  >
                    <Trash2 className="size-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
