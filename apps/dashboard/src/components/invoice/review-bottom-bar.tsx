"use client";

import { Save, Loader2, Command, CornerDownLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ReviewBottomBarProps {
  isDirty: boolean;
  isSaving: boolean;
  canApprove: boolean;
  onSave: () => void;
  onApprove: () => void;
}

export function ReviewBottomBar({
  isDirty,
  isSaving,
  canApprove,
  onSave,
  onApprove,
}: ReviewBottomBarProps) {
  return (
    <div className="flex h-[49px] items-center bg-background shrink-0 px-4 gap-3">
      {/* Save draft — left side */}
      <Button
        variant="ghost"
        size="sm"
        onClick={onSave}
        disabled={!isDirty || isSaving}
        className="gap-1.5 text-muted-foreground cursor-pointer disabled:cursor-not-allowed text-sm h-8"
      >
        {isSaving ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <Save className="size-3.5" />
        )}
        Save draft
      </Button>

      <div className="flex-1" />

      {/* Confirm Invoice (green) — right side */}
      <Button
        size="sm"
        onClick={onApprove}
        disabled={!canApprove || isSaving}
        className="gap-1.5 cursor-pointer disabled:cursor-not-allowed h-8 bg-[#c8d630] hover:bg-[#b8c420] text-[#2a2d00] font-semibold text-sm shadow-none"
      >
        Confirm Invoice
        <kbd className="inline-flex h-4 items-center gap-0.5 rounded border border-[#2a2d00]/20 bg-[#2a2d00]/10 px-1 font-mono text-[10px]">
          <Command className="size-2.5" />
          <CornerDownLeft className="size-2.5" />
        </kbd>
      </Button>
    </div>
  );
}
