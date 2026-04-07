"use client";

import { useCallback } from "react";
import { useDropzone } from "react-dropzone";
import { Upload } from "lucide-react";
import { useInboxUpload } from "@/hooks/use-inbox-upload";
import { cn } from "@/lib/utils";

interface InboxUploadZoneProps {
  children: React.ReactNode;
  onSuccess?: () => void;
}

const ACCEPT = {
  "application/pdf": [".pdf"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "image/webp": [".webp"],
  "image/heic": [".heic"],
  "image/heif": [".heif"],
  "image/avif": [".avif"],
};

export function InboxUploadZone({ children, onSuccess }: InboxUploadZoneProps) {
  const { upload, isUploading } = useInboxUpload({ onSuccess });

  const onDrop = useCallback(
    (acceptedFiles: File[]) => {
      if (acceptedFiles.length > 0) {
        upload(acceptedFiles);
      }
    },
    [upload],
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: ACCEPT,
    maxSize: 5 * 1024 * 1024,
    maxFiles: 25,
    noClick: true,
    noKeyboard: true,
    disabled: isUploading,
  });

  return (
    <div {...getRootProps()} className="relative h-full">
      <input {...getInputProps()} />
      {children}

      {/* Drag overlay */}
      {isDragActive && (
        <div className="absolute inset-0 z-40 flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-primary/5 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-2 text-primary">
            <Upload className="size-8" />
            <p className="text-sm font-medium">Drop files to upload</p>
            <p className="text-xs text-primary/70">PDF, JPEG, PNG, WebP, HEIC</p>
          </div>
        </div>
      )}
    </div>
  );
}
