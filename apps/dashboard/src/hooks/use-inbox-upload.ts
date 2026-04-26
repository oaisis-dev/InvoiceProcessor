"use client";

import { useState, useCallback } from "react";
import { toast } from "@/lib/toast";

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
const MAX_FILES = 25;
const ALLOWED_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/avif",
];

export function useInboxUpload(options?: { onSuccess?: () => void }) {
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);

  const upload = useCallback(
    async (files: File[]) => {
      // Validate
      if (files.length > MAX_FILES) {
        toast.error(`Maximum ${MAX_FILES} files allowed per upload`);
        return;
      }

      const validFiles = files.filter((file) => {
        if (file.size > MAX_FILE_SIZE) {
          toast.error(`"${file.name}" exceeds 5MB limit`);
          return false;
        }
        if (!ALLOWED_TYPES.includes(file.type)) {
          toast.error(`"${file.name}" has unsupported type`);
          return false;
        }
        return true;
      });

      if (validFiles.length === 0) return;

      setIsUploading(true);
      setProgress(0);

      const toastId = toast.loading(`Uploading ${validFiles.length} file(s)...`);

      try {
        const formData = new FormData();
        for (const file of validFiles) {
          formData.append("files", file);
        }

        const response = await fetch("/api/inbox/upload", {
          method: "POST",
          body: formData,
        });

        if (!response.ok) {
          const err = await response.json().catch(() => ({}));
          throw new Error(err?.error?.message ?? "Upload failed");
        }

        const result = await response.json();
        setProgress(100);

        toast.success(`${result.count} file(s) uploaded`, { id: toastId });
        options?.onSuccess?.();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Upload failed",
          { id: toastId },
        );
      } finally {
        setIsUploading(false);
        setProgress(0);
      }
    },
    [options],
  );

  return { upload, isUploading, progress };
}
