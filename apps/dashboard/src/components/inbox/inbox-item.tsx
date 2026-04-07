"use client";

import { EmailStatusBadge } from "@/components/email-status-badge";
import { cn } from "@/lib/utils";
import type { EmailIngestionWithAttachments } from "@/types/database";

interface InboxItemProps {
  item: EmailIngestionWithAttachments;
  isSelected: boolean;
  isBulkSelected: boolean;
  onClick: (e: React.MouseEvent) => void;
}

function formatInboxDate(dateStr: string): string {
  const date = new Date(dateStr);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const year = date.getFullYear();
  return `${month}/${day}/${year}`;
}

export function InboxItem({
  item,
  isSelected,
  isBulkSelected,
  onClick,
}: InboxItemProps) {
  const isProcessing = item.status === "processing" || item.status === "received";
  const displayName = item.display_name || item.from_email;

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col w-full items-start gap-2 border p-4 text-left text-sm h-[90px] transition-colors",
        (isSelected && !isBulkSelected) || isBulkSelected
          ? "bg-[#141414] border-[#2C2C2C]"
          : "border-transparent hover:bg-[#111] hover:border-[#222]",
      )}
    >
      <div className="flex w-full flex-col gap-1">
        {/* Row 1: Vendor name + Date */}
        <div className="flex items-center mb-1">
          <div className="font-semibold text-white">
            {isProcessing ? (
              <div className="h-3 w-[120px] animate-pulse rounded bg-[#222] mb-1" />
            ) : (
              displayName
            )}
          </div>
          <div
            className={cn(
              "ml-auto text-xs select-text",
              isSelected ? "text-[#ccc]" : "text-[#666]",
            )}
          >
            {isProcessing ? (
              <div className="h-3 w-[50px] animate-pulse rounded bg-[#222]" />
            ) : (
              formatInboxDate(item.created_at)
            )}
          </div>
        </div>

        {/* Row 2: Amount + Status */}
        <div className="flex items-center">
          <div className="text-xs font-medium text-[#999]">
            {isProcessing ? (
              <div className="h-3 w-[50px] animate-pulse rounded bg-[#222]" />
            ) : (
              item.amount != null && (
                <span>{item.currency ?? "$"}{Number(item.amount).toFixed(2)}</span>
              )
            )}
          </div>
          <div className="ml-auto">
            {isProcessing ? (
              <div className="h-4 w-[60px] animate-pulse rounded bg-[#222]" />
            ) : (
              <EmailStatusBadge status={item.status} />
            )}
          </div>
        </div>
      </div>
    </button>
  );
}
