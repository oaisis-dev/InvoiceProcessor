import * as React from "react";
import {
  Inbox,
  LoaderCircle,
  CircleCheck,
  CircleX,
  Clock,
  FileQuestion,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { EmailIngestionStatus } from "@/types/database";

export type { EmailIngestionStatus };

export interface EmailStatusBadgeProps {
  status: EmailIngestionStatus;
  className?: string;
}

const statusConfig: Record<
  EmailIngestionStatus,
  { label: string; icon: React.ElementType; className: string }
> = {
  received: {
    label: "Received",
    icon: Inbox,
    className: "bg-blue-500/10 text-blue-400",
  },
  processing: {
    label: "Processing",
    icon: LoaderCircle,
    className: "bg-amber-500/10 text-amber-400",
  },
  completed: {
    label: "Completed",
    icon: CircleCheck,
    className: "bg-green-500/10 text-green-400",
  },
  failed: {
    label: "Failed",
    icon: CircleX,
    className: "bg-red-500/10 text-red-400",
  },
  pending: {
    label: "Pending",
    icon: Clock,
    className: "bg-blue-500/10 text-blue-400",
  },
  other: {
    label: "Other",
    icon: FileQuestion,
    className: "bg-gray-500/10 text-gray-400",
  },
};

export function EmailStatusBadge({
  status,
  className,
}: EmailStatusBadgeProps) {
  const config = statusConfig[status];
  if (!config) return null;
  const Icon = config.icon;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-normal leading-4 whitespace-nowrap",
        config.className,
        className
      )}
    >
      <Icon
        className={cn(
          "size-3",
          status === "processing" && "animate-spin"
        )}
        aria-hidden="true"
      />
      {config.label}
    </span>
  );
}
