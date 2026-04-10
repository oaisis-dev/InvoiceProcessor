"use client";

import { Save, ChevronLeft, ChevronRight, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ReviewBottomBarProps {
  isDirty: boolean;
  isSaving: boolean;
  canApprove: boolean;
  invoiceIndex: number;
  totalCount: number;
  onSave: () => void;
  onApprove: () => void;
  onPrev: () => void;
  onNext: () => void;
}

export function ReviewBottomBar({
  isDirty,
  isSaving,
  canApprove,
  invoiceIndex,
  totalCount,
  onSave,
  onApprove,
  onPrev,
  onNext,
}: ReviewBottomBarProps) {
  return (
    <div className="flex h-[49px] border-t border-[var(--sidebar-border)] bg-background shrink-0">
      {/* Sidebar column (matches w-[260px] from parent) */}
      <div className="w-[260px] shrink-0 border-r border-[var(--sidebar-border)] px-4 flex items-center">
        <Button
          variant="ghost"
          size="sm"
          onClick={onSave}
          disabled={!isDirty || isSaving}
          className="gap-1.5 text-muted-foreground cursor-pointer disabled:cursor-not-allowed"
        >
          {isSaving ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Save className="size-3.5" />
          )}
          Save draft
        </Button>
      </div>

      {/* Form column (flex-1) — center: page navigation */}
      <div className="flex-1 min-w-0 border-r border-[var(--sidebar-border)] px-4 flex items-center justify-center">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            className="size-7 cursor-pointer disabled:cursor-not-allowed"
            onClick={onPrev}
            disabled={invoiceIndex <= 0}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span className="text-xs text-muted-foreground tabular-nums">
            {totalCount > 0 ? `${invoiceIndex + 1} of ${totalCount}` : "No invoices"}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="size-7 cursor-pointer disabled:cursor-not-allowed"
            onClick={onNext}
            disabled={invoiceIndex >= totalCount - 1}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
      </div>

      {/* PDF column (matches w-[40%] from parent) — right: approve */}
      <div className="w-[40%] shrink-0 px-4 flex items-center justify-end">
        <Button
          size="sm"
          onClick={onApprove}
          disabled={!canApprove || isSaving}
          className="gap-1.5 cursor-pointer disabled:cursor-not-allowed"
        >
          <Check className="size-3.5" />
          Approve &amp; Add to Excel
        </Button>
      </div>
    </div>
  );
}
