"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Upload, X, AlertCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  GlassCard,
  GlassCardHeader,
  GlassCardContent,
} from "@/components/ui/glass-card";
import { Button } from "@/components/ui/button";
import { UploadProgressCard } from "@/components/upload-progress-card";
import { getInvoiceStatus, uploadInvoices } from "@/lib/api-client";
import {
  formatStatusLabel,
  isNonTerminalStatus,
  isTerminalStatus,
  resolveStatusProgress,
} from "@/lib/invoice-status";
import type { InvoiceStatus } from "@/types/database";

const MAX_FILES = 20;
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_FILE_SIZE_LABEL = "10 MB";
const ACCEPTED_MIME = "application/pdf";
const ACCEPTED_EXT = ".pdf";

const POLL_INTERVAL_MS = 2_000;
const POLL_FAILURE_LIMIT = 3;
const POLL_TIMEOUT_MS = 5 * 60_000;

type UploadLifecycleStatus = InvoiceStatus | "uploading";

interface UploadItem {
  id: string;
  file: File;
  validationError: string | null;
  status: UploadLifecycleStatus;
  invoiceId: string | null;
  progress: number;
  reason: string | null;
  pollFailureCount: number;
  pollStartedAt: number | null;
}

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

function createUploadItem(file: File): UploadItem {
  return {
    id: crypto.randomUUID(),
    file,
    validationError: validateFile(file),
    status: "queued",
    invoiceId: null,
    progress: 0,
    reason: null,
    pollFailureCount: 0,
    pollStartedAt: null,
  };
}

function canUploadItem(item: UploadItem): boolean {
  return item.validationError === null && item.status === "queued" && !item.invoiceId;
}

function canPollItem(item: UploadItem): boolean {
  if (!item.invoiceId || item.validationError !== null || item.status === "uploading") {
    return false;
  }
  return isNonTerminalStatus(item.status);
}

export function UploadSection() {
  const [items, setItems] = useState<UploadItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const itemsRef = useRef<UploadItem[]>([]);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const addFiles = useCallback((fileList: FileList | null) => {
    if (!fileList) return;

    setItems((prev) => {
      const currentValidCount = prev.filter((entry) => entry.validationError === null).length;
      let addedValid = 0;

      const newItems = Array.from(fileList).map((file) => {
        const next = createUploadItem(file);

        if (next.validationError === null && currentValidCount + addedValid >= MAX_FILES) {
          next.validationError = `Maximum ${MAX_FILES} files allowed.`;
        } else if (next.validationError === null) {
          addedValid += 1;
        }

        return next;
      });

      return [...prev, ...newItems];
    });
  }, []);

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
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const uploadableItems = useMemo(() => items.filter(canUploadItem), [items]);

  const handleUpload = useCallback(async () => {
    if (uploadableItems.length === 0) return;

    setIsSubmitting(true);

    const targetIds = new Set(uploadableItems.map((item) => item.id));
    setItems((prev) =>
      prev.map((item) => {
        if (!targetIds.has(item.id)) return item;
        return {
          ...item,
          status: "uploading",
          progress: 10,
          reason: null,
          pollFailureCount: 0,
          pollStartedAt: null,
        };
      })
    );

    try {
      const result = await uploadInvoices(
        uploadableItems.map((item) => item.file),
        uploadableItems.map((item) => item.id)
      );

      const resultByFileId = new Map(
        (result.results ?? [])
          .filter((entry) => entry.file_id)
          .map((entry) => [entry.file_id as string, entry])
      );

      const resultByFilename = new Map<string, typeof result.results>();
      for (const entry of result.results ?? []) {
        if (!entry.file_id) {
          const bucket = resultByFilename.get(entry.filename) ?? [];
          bucket.push(entry);
          resultByFilename.set(entry.filename, bucket);
        }
      }

      const now = Date.now();
      let successCount = 0;
      let failedCount = 0;

      setItems((prev) =>
        prev.map((item) => {
          if (!targetIds.has(item.id)) return item;

          const byId = resultByFileId.get(item.id);
          const byName = resultByFilename.get(item.file.name)?.shift();
          const resultItem = byId ?? byName;

          if (!resultItem || !resultItem.id || resultItem.status === "failed") {
            failedCount += 1;
            return {
              ...item,
              status: "failed",
              progress: 100,
              reason: resultItem?.reason ?? "Upload failed before processing started.",
              invoiceId: resultItem?.id ?? null,
              pollFailureCount: POLL_FAILURE_LIMIT,
              pollStartedAt: null,
            };
          }

          successCount += 1;
          const nextStatus = resultItem.status;
          return {
            ...item,
            status: nextStatus,
            invoiceId: resultItem.id,
            progress: resolveStatusProgress(nextStatus),
            reason: null,
            pollFailureCount: 0,
            pollStartedAt: now,
          };
        })
      );

      if (successCount > 0 && failedCount === 0) {
        toast.success(`${successCount} invoice${successCount === 1 ? "" : "s"} uploaded successfully`);
      } else if (successCount > 0 && failedCount > 0) {
        toast.warning(`${successCount} uploaded, ${failedCount} failed. Check file cards for details.`);
      } else {
        toast.error("All files failed to upload. Check file cards for details.");
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Upload failed. Please try again.";

      setItems((prev) =>
        prev.map((item) => {
          if (!targetIds.has(item.id)) return item;
          return {
            ...item,
            status: "failed",
            progress: 100,
            reason: message,
            pollFailureCount: POLL_FAILURE_LIMIT,
            pollStartedAt: null,
          };
        })
      );

      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  }, [uploadableItems]);

  useEffect(() => {
    if (!items.some(canPollItem)) return;

    let cancelled = false;

    const pollStatuses = async () => {
      const snapshot = itemsRef.current;
      const activeItems = snapshot.filter(canPollItem);
      if (activeItems.length === 0) return;

      const now = Date.now();
      const responses = await Promise.allSettled(
        activeItems.map(async (item) => {
          const payload = await getInvoiceStatus(item.invoiceId!);
          return { itemId: item.id, payload };
        })
      );

      if (cancelled) return;

      const successMap = new Map(
        responses
          .filter((result): result is PromiseFulfilledResult<{ itemId: string; payload: Awaited<ReturnType<typeof getInvoiceStatus>> }> => result.status === "fulfilled")
          .map((result) => [result.value.itemId, result.value.payload])
      );

      const failedIds = new Set(
        responses
          .filter((result): result is PromiseRejectedResult => result.status === "rejected")
          .map((_, index) => activeItems[index]?.id)
          .filter((id): id is string => Boolean(id))
      );

      setItems((prev) =>
        prev.map((item) => {
          if (!canPollItem(item)) return item;

          const startedAt = item.pollStartedAt ?? now;
          const timedOut = now - startedAt >= POLL_TIMEOUT_MS;
          if (timedOut) {
            return {
              ...item,
              status: "failed",
              progress: 100,
              reason: item.reason ?? "Processing timed out before completion.",
              pollFailureCount: POLL_FAILURE_LIMIT,
              pollStartedAt: null,
            };
          }

          const payload = successMap.get(item.id);
          if (payload) {
            const nextStatus = payload.status;
            return {
              ...item,
              status: nextStatus,
              progress: resolveStatusProgress(
                payload.status,
                payload.progress,
                payload.processing_stage
              ),
              reason: payload.error_message ?? item.reason,
              pollFailureCount: 0,
              pollStartedAt: isTerminalStatus(nextStatus) ? null : startedAt,
            };
          }

          if (failedIds.has(item.id)) {
            const failureCount = item.pollFailureCount + 1;
            if (failureCount >= POLL_FAILURE_LIMIT) {
              return {
                ...item,
                status: "failed",
                progress: 100,
                reason:
                  item.reason
                  ?? "Unable to refresh processing status. Please check invoice detail.",
                pollFailureCount: failureCount,
                pollStartedAt: null,
              };
            }

            return {
              ...item,
              pollFailureCount: failureCount,
            };
          }

          return item;
        })
      );
    };

    void pollStatuses();
    const interval = setInterval(() => {
      void pollStatuses();
    }, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [items]);

  const validItems = items.filter((item) => item.validationError === null);
  const invalidItems = items.filter((item) => item.validationError !== null);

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
          <p className="text-lg font-medium text-foreground">Drop your PDF files here</p>
          <p className="mt-1 text-sm text-muted-foreground">
            PDF files only, up to {MAX_FILES} files, max {MAX_FILE_SIZE_LABEL} each
          </p>
          <Button
            type="button"
            variant="outline"
            className="mt-6"
            onClick={handleBrowse}
            disabled={isSubmitting}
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

        {invalidItems.length > 0 && (
          <div className="mt-4 flex flex-col gap-2">
            {invalidItems.map((item) => (
              <div
                key={item.id}
                className="flex items-center gap-3 rounded-lg border border-red-200 bg-red-50/50 px-4 py-3"
              >
                <AlertCircle className="size-5 shrink-0 text-red-500" aria-hidden="true" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium text-red-700">
                    {item.file.name}
                  </span>
                  <span className="text-xs text-red-600">{item.validationError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => removeFile(item.id)}
                  className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  aria-label={`Remove ${item.file.name}`}
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}

        {validItems.length > 0 && (
          <div className="mt-4 flex flex-col gap-3">
            {validItems.map((item) => (
              <div key={item.id} className="rounded-xl border border-border/50 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <UploadProgressCard
                      filename={item.file.name}
                      status={item.status}
                      progress={item.progress}
                      error={item.reason ?? undefined}
                      statusLabel={
                        item.status === "uploading"
                          ? "Uploading"
                          : formatStatusLabel(item.status)
                      }
                    />
                  </div>
                  {item.status === "queued" && !isSubmitting && !item.invoiceId && (
                    <button
                      type="button"
                      onClick={() => removeFile(item.id)}
                      className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      aria-label={`Remove ${item.file.name}`}
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                  <span>{formatFileSize(item.file.size)}</span>
                  {item.invoiceId && item.status === "ready_for_review" && (
                    <Button size="xs" variant="outline" asChild>
                      <Link href={`/invoices/${item.invoiceId}`}>Review Invoice</Link>
                    </Button>
                  )}
                  {item.invoiceId && item.status !== "ready_for_review" && (
                    <Button size="xs" variant="ghost" asChild>
                      <Link href={`/invoices/${item.invoiceId}`}>Open Invoice</Link>
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {uploadableItems.length > 0 && (
          <div className="mt-4 flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              {uploadableItems.length} file{uploadableItems.length === 1 ? "" : "s"} ready to upload
            </p>
            <Button onClick={handleUpload} disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Uploading...
                </>
              ) : (
                <>
                  <Upload className="size-4" />
                  Upload {uploadableItems.length} File{uploadableItems.length === 1 ? "" : "s"}
                </>
              )}
            </Button>
          </div>
        )}
      </GlassCardContent>
    </GlassCard>
  );
}
