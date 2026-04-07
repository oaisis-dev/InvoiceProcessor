"use client";

import { Mail, Upload, Globe } from "lucide-react";
import { cn } from "@/lib/utils";
import type { EmailIngestionSource } from "@/types/database";

const sourceConfig: Record<
  string,
  { icon: React.ElementType; label: string; className: string }
> = {
  google: { icon: Mail, label: "Gmail", className: "text-red-500" },
  microsoft: { icon: Mail, label: "Outlook", className: "text-blue-500" },
  email: { icon: Mail, label: "Email", className: "text-gray-500" },
  upload: { icon: Upload, label: "Upload", className: "text-green-500" },
};

export function InboxSourceIcon({
  source,
  provider,
  className,
}: {
  source: EmailIngestionSource;
  provider?: string | null;
  className?: string;
}) {
  const key = source === "upload" ? "upload" : provider ?? "email";
  const config = sourceConfig[key] ?? sourceConfig.email!;
  const Icon = config.icon;

  return (
    <span title={config.label}>
      <Icon className={cn("size-4", config.className, className)} />
    </span>
  );
}
