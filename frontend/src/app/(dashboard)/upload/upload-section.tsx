"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { Upload, FileText, X, AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  GlassCard,
  GlassCardHeader,
  GlassCardContent,
} from "@/components/ui/glass-card";
import { Button } from "@/components/ui/button";
import { uploadInvoices } from "@/lib/api-client";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MAX_FILES = 20;
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_FILE_SIZE_LABEL = "10 MB";
const ACCEPTED_MIME = "application/pdf";
const ACCEPTED_EXT = ".pdf";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface QueuedFile {
  id: string;
  file: File;
  error: string | null;
}

type UploadState = "idle" | "uploading" | "done" | "error";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function validateFile(file: File): string | null {
  const ext = file.name.toLowerCase().split(".").pop();
  if (file.type !== ACCEPTED_MIME && ext !== "pdf") {
    return `"${file.name}" is not a PDF file.`;
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return `"${file.name}" exceeds ${MAX_FILE_SIZE_LABEL} (${formatFileSize(file.size)}).`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function UploadSection() {
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([]);
  const [uploadState, setUploadState] = useState<UploadState>("idle");
  const [uploadedIds, setUploadedIds] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const validFiles = queuedFiles.filter((f) => f.error === null);

  /** Add files from a FileList (drag-drop or browse). */
  const addFiles = useCallback((fileList: FileList | null) => {
    if (!fileList) return;

    setQueuedFiles((prev) => {
      const currentValidCount = prev.filter((f) => f.error === null).length;
      let added = 0;
      const newEntries: QueuedFile[] = [];

      for (const file of Array.from(fileList)) {
        const validationError = validateFile(file);

        // Check max files limit for valid files only
        if (!validationError && currentValidCount + added >= MAX_FILES) {
          newEntries.push({
            id: `${file.name}-${Date.now()}-${Math.random()}`,
            file,
            error: `Maximum ${MAX_FILES} files allowed.`,
          });
          continue;
        }

        if (!validationError) added++;

        newEntries.push({
          id: `${file.name}-${Date.now()}-${Math.random()}`,
          file,
          error: validationError,
        });
      }

      return [...prev, ...newEntries];
    });
  }, []);

  // ---- Drag-and-drop handlers ----

  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDragging(false);
    }
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      addFiles(e.dataTransfer.files);
    },
    [addFiles]
  );

  const handleFileInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      addFiles(e.target.files);
      e.target.value = "";
    },
    [addFiles]
  );

  const handleBrowse = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const removeFile = useCallback((id: string) => {
    setQueuedFiles((prev) => prev.filter((f) => f.id !== id));
  }, []);

  // ---- Upload handler ----

  const handleUpload = useCallback(async () => {
    const filesToUpload = queuedFiles
      .filter((f) => f.error === null)
      .map((f) => f.file);

    if (filesToUpload.length === 0) return;

    setUploadState("uploading");

    try {
      const result = await uploadInvoices(filesToUpload);
      setUploadState("done");
      setUploadedIds(result.invoiceIds);
      setQueuedFiles([]);
      toast.success(
        `${result.uploaded} invoice${result.uploaded === 1 ? "" : "s"} uploaded successfully`
      );
    } catch (err) {
      setUploadState("error");
      const message =
        err instanceof Error ? err.message : "Upload failed. Please try again.";
      toast.error(message);
    }
  }, [queuedFiles]);

  const handleReset = useCallback(() => {
    setQueuedFiles([]);
    setUploadState("idle");
    setUploadedIds([]);
  }, []);

  // ---- Render ----

  return (
    <GlassCard>
      <GlassCardHeader className="px-8 pt-8">
        <h2 className="text-lg font-semibold leading-7 tracking-tight text-foreground">
          Upload Invoices
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Upload PDF invoices for AI-powered processing and extraction
        </p>
      </GlassCardHeader>
      <GlassCardContent className="px-8 pb-8">
        {/* Success state */}
        {uploadState === "done" ? (
          <div className="flex min-h-[200px] flex-col items-center justify-center rounded-xl border-2 border-dashed border-green-200 bg-green-50/30 py-8">
            <CheckCircle2
              className="mb-4 size-12 text-green-600"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <p className="text-lg font-medium text-foreground">
              Upload complete
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {uploadedIds.length} invoice
              {uploadedIds.length === 1 ? " has" : "s have"} been queued for
              processing
            </p>
            <div className="mt-6 flex items-center gap-3">
              <Button variant="default" size="sm" asChild>
                <Link href="/invoices">View Invoices</Link>
              </Button>
              <Button variant="outline" size="sm" onClick={handleReset}>
                Upload More
              </Button>
            </div>
          </div>
        ) : (
          <>
            {/* Drop zone */}
            <div
              role="region"
              aria-label="File upload drop zone"
              data-testid="drop-zone"
              data-dragging={isDragging ? "true" : "false"}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`flex min-h-[200px] flex-col items-center justify-center rounded-xl border-2 border-dashed transition-colors ${
                isDragging
                  ? "border-primary bg-primary/5"
                  : "border-border bg-muted/30"
              }`}
            >
              <Upload
                className="mb-4 size-12 text-primary"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <p className="text-lg font-medium text-foreground">
                Drop your PDF files here
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                PDF files only, up to {MAX_FILES} files, max{" "}
                {MAX_FILE_SIZE_LABEL} each
              </p>
              <Button
                type="button"
                variant="outline"
                className="mt-6"
                onClick={handleBrowse}
                disabled={uploadState === "uploading"}
              >
                Browse Files
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ACCEPTED_EXT}
                onChange={handleFileInputChange}
                className="hidden"
                aria-label="Select PDF files to upload"
              />
            </div>

            {/* Queued files list */}
            {queuedFiles.length > 0 && (
              <div className="mt-4 flex flex-col gap-2">
                {queuedFiles.map((entry) => (
                  <div
                    key={entry.id}
                    className={`flex items-center gap-3 rounded-lg border px-4 py-3 ${
                      entry.error
                        ? "border-red-200 bg-red-50/50"
                        : "border-border/50 bg-white/50"
                    }`}
                  >
                    {entry.error ? (
                      <AlertCircle
                        className="size-5 shrink-0 text-red-500"
                        aria-hidden="true"
                      />
                    ) : (
                      <FileText
                        className="size-5 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                    )}
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span
                        className={`truncate text-sm font-medium ${
                          entry.error ? "text-red-700" : "text-foreground"
                        }`}
                      >
                        {entry.file.name}
                      </span>
                      {entry.error ? (
                        <span className="text-xs text-red-600">
                          {entry.error}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {formatFileSize(entry.file.size)}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFile(entry.id)}
                      disabled={uploadState === "uploading"}
                      className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                      aria-label={`Remove ${entry.file.name}`}
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Upload button */}
            {validFiles.length > 0 && (
              <div className="mt-4 flex items-center justify-between">
                <p className="text-sm text-muted-foreground">
                  {validFiles.length} file
                  {validFiles.length === 1 ? "" : "s"} ready to upload
                </p>
                <Button
                  onClick={handleUpload}
                  disabled={uploadState === "uploading"}
                >
                  {uploadState === "uploading" ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Uploading...
                    </>
                  ) : (
                    <>
                      <Upload className="size-4" />
                      Upload {validFiles.length} File
                      {validFiles.length === 1 ? "" : "s"}
                    </>
                  )}
                </Button>
              </div>
            )}
          </>
        )}
      </GlassCardContent>
    </GlassCard>
  );
}
