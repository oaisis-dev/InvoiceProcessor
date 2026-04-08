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
    <div className="flex items-center justify-between border-t border-border bg-background px-4 py-2.5 shrink-0">
      {/* Left: Save draft */}
      <Button
        variant="ghost"
        size="sm"
        onClick={onSave}
        disabled={!isDirty || isSaving}
        className="gap-1.5 text-muted-foreground"
      >
        {isSaving ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <Save className="size-3.5" />
        )}
        Save draft
      </Button>

      {/* Center: Navigation */}
      <div className="flex items-center gap-3">
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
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
          className="size-7"
          onClick={onNext}
          disabled={invoiceIndex >= totalCount - 1}
        >
          <ChevronRight className="size-4" />
        </Button>
      </div>

      {/* Right: Approve */}
      <Button
        size="sm"
        onClick={onApprove}
        disabled={!canApprove || isSaving}
        className="gap-1.5"
      >
        <Check className="size-3.5" />
        Approve &amp; Add to Excel
      </Button>
    </div>
  );
}
