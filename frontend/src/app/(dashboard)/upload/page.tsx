"use client";

import { useCallback, useRef, useState } from "react";
import { Upload, Mail, X, FileText, AlertCircle } from "lucide-react";
import {
  GlassCard,
  GlassCardHeader,
  GlassCardContent,
} from "@/components/ui/glass-card";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";

const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB
const ACCEPTED_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/jpg",
];
const ACCEPTED_EXTENSIONS = [".pdf", ".png", ".jpg", ".jpeg"];

interface FileEntry {
  id: string;
  file: File;
  status: "pending" | "uploading" | "done" | "error";
  error?: string;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function validateFile(file: File): string | null {
  const ext = `.${file.name.split(".").pop()?.toLowerCase()}`;
  if (!ACCEPTED_TYPES.includes(file.type) && !ACCEPTED_EXTENSIONS.includes(ext)) {
    return `"${file.name}" has an unsupported file type. Only PDF, PNG, and JPG files are accepted.`;
  }
  if (file.size > MAX_FILE_SIZE) {
    return `"${file.name}" exceeds the 50MB limit (${formatFileSize(file.size)}).`;
  }
  return null;
}

export default function UploadPage() {
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const processFiles = useCallback((fileList: FileList | null) => {
    if (!fileList) return;

    const newErrors: string[] = [];
    const newFiles: FileEntry[] = [];

    Array.from(fileList).forEach((file) => {
      const error = validateFile(file);
      if (error) {
        newErrors.push(error);
      } else {
        newFiles.push({
          id: `${file.name}-${Date.now()}-${Math.random()}`,
          file,
          status: "pending",
        });
      }
    });

    setErrors((prev) => [...prev, ...newErrors]);
    setFiles((prev) => [...prev, ...newFiles]);
  }, []);

  const handleDragOver = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(true);
    },
    []
  );

  const handleDragLeave = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      if (!e.currentTarget.contains(e.relatedTarget as Node)) {
        setIsDragging(false);
      }
    },
    []
  );

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      processFiles(e.dataTransfer.files);
    },
    [processFiles]
  );

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      processFiles(e.target.files);
      // Reset so re-selecting the same file triggers change
      e.target.value = "";
    },
    [processFiles]
  );

  const handleBrowse = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const removeFile = useCallback((id: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== id));
  }, []);

  const dismissError = useCallback((index: number) => {
    setErrors((prev) => prev.filter((_, i) => i !== index));
  }, []);

  return (
    <div className="flex flex-col gap-8">
      {/* Upload Invoices */}
      <GlassCard>
        <GlassCardHeader className="px-8 pt-8">
          <h2 className="text-lg font-semibold leading-7 tracking-tight text-[var(--text-primary)]">
            Upload Invoices
          </h2>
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
            className={`flex min-h-[280px] flex-col items-center justify-center rounded-[var(--radius-lg)] border-2 border-dashed transition-colors ${
              isDragging
                ? "border-[var(--primary)] bg-[var(--primary-05)]"
                : "border-[var(--primary-10)] bg-muted/30"
            }`}
          >
            <Upload
              className="mb-4 size-12 text-[var(--primary)]"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <p className="text-lg font-medium leading-7 tracking-tight text-[var(--text-primary)]">
              Drop your invoice files here
            </p>
            <p className="mt-2 text-sm leading-5 tracking-normal text-[var(--text-secondary)]">
              Supports PDF and image files (PNG, JPG)
            </p>
            <Button
              type="button"
              variant="outline"
              className="mt-6 rounded-[var(--radius-sm)] border-[var(--primary-10)] bg-[var(--bg-page)] text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--primary-05)]"
              onClick={handleBrowse}
            >
              Browse Files
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.png,.jpg,.jpeg"
              onChange={handleFileChange}
              className="hidden"
              aria-label="Upload invoice files"
            />
          </div>

          {/* Error messages */}
          {errors.length > 0 && (
            <div className="mt-4 flex flex-col gap-2">
              {errors.map((error, index) => (
                <div
                  key={`${error}-${index}`}
                  className="flex items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--error-10)] px-4 py-2 text-sm text-[var(--error)]"
                >
                  <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
                  <span className="flex-1">{error}</span>
                  <button
                    type="button"
                    onClick={() => dismissError(index)}
                    className="shrink-0 cursor-pointer rounded p-0.5 hover:bg-[var(--error-10)]"
                    aria-label={`Dismiss error: ${error}`}
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* File cards */}
          {files.length > 0 && (
            <div className="mt-4 flex flex-col gap-2">
              {files.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center gap-3 rounded-[var(--radius-sm)] border border-[var(--primary-10)] bg-white/50 px-4 py-3"
                >
                  <FileText
                    className="size-5 shrink-0 text-[var(--primary)]"
                    aria-hidden="true"
                  />
                  <div className="flex flex-1 flex-col">
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      {entry.file.name}
                    </span>
                    <span className="text-xs text-[var(--text-secondary)]">
                      {formatFileSize(entry.file.size)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeFile(entry.id)}
                    className="shrink-0 cursor-pointer rounded p-1 hover:bg-[var(--primary-05)]"
                    aria-label={`Remove ${entry.file.name}`}
                  >
                    <X className="size-4 text-[var(--text-secondary)]" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </GlassCardContent>
      </GlassCard>

      {/* Email Inbox Integration */}
      <GlassCard>
        <GlassCardHeader className="px-8 pt-8">
          <div className="flex items-start justify-between">
            <div className="flex flex-col gap-2">
              <h2 className="text-lg font-semibold leading-7 tracking-tight text-[var(--text-primary)]">
                Email Inbox Integration
              </h2>
              <p className="text-sm leading-5 text-[var(--text-secondary)]">
                Automatically ingest invoices sent to your email
              </p>
            </div>
            <span className="inline-flex items-center rounded-full bg-secondary px-3 py-1 text-xs text-[var(--text-secondary)]">
              Not Connected
            </span>
          </div>
        </GlassCardHeader>
        <GlassCardContent className="px-8 pb-8">
          <div className="flex flex-col gap-4">
            <div className="flex gap-4">
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="flex-1">
                    <Button
                      type="button"
                      variant="outline"
                      disabled
                      className="w-full rounded-[var(--radius-sm)] border-[var(--primary-10)] bg-[var(--bg-page)] text-sm font-medium text-[var(--text-primary)]"
                    >
                      <Mail className="size-4" aria-hidden="true" />
                      Connect Gmail
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>Coming Soon</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="flex-1">
                    <Button
                      type="button"
                      variant="outline"
                      disabled
                      className="w-full rounded-[var(--radius-sm)] border-[var(--primary-10)] bg-[var(--bg-page)] text-sm font-medium text-[var(--text-primary)]"
                    >
                      <Mail className="size-4" aria-hidden="true" />
                      Connect Outlook
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>Coming Soon</TooltipContent>
              </Tooltip>
            </div>
            <p className="text-center text-xs text-[var(--text-secondary)]">
              We&apos;ll request permission to read invoices from your inbox
            </p>
          </div>
        </GlassCardContent>
      </GlassCard>
    </div>
  );
}
