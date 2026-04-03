"use client";

import { Button } from "@/components/ui/button";
import { Loader2, Save, Undo2, Redo2, RotateCcw } from "lucide-react";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

export interface ActionBarProps {
  // Toolbar actions
  saveState: SaveState;
  saveError: string | null;
  canUndo: boolean;
  canRedo: boolean;
  onSave: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onReset: () => void;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function ActionBar({
  saveState,
  saveError,
  canUndo,
  canRedo,
  onSave,
  onUndo,
  onRedo,
  onReset,
}: ActionBarProps) {
  return (
    <div className="flex items-center px-2 py-1 border-b border-[#e0e0e0] gap-1.5 bg-white dark:bg-[#1e1e1e] dark:border-[#3a3a3a]">
      {/* Save */}
      <Button
        size="sm"
        className="h-7 text-xs px-3"
        onClick={onSave}
        disabled={saveState !== "dirty" && saveState !== "error"}
      >
        {saveState === "saving" ? (
          <Loader2 className="size-3 animate-spin" />
        ) : (
          <Save className="size-3" />
        )}
        {saveState === "saving" ? "Saving..." : "Save"}
      </Button>
      {/* Undo / Redo */}
      <Button
        variant="ghost"
        size="icon-xs"
        className="size-6"
        onClick={onUndo}
        disabled={!canUndo}
        title="Undo (Ctrl+Z)"
      >
        <Undo2 className="size-3" />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        className="size-6"
        onClick={onRedo}
        disabled={!canRedo}
        title="Redo (Ctrl+Shift+Z)"
      >
        <Redo2 className="size-3" />
      </Button>
      {/* Reset */}
      <Button
        variant="ghost"
        size="sm"
        className="h-7 text-xs px-2"
        onClick={onReset}
        disabled={saveState === "idle" && !canUndo}
        title="Reset to last saved"
      >
        <RotateCcw className="size-3" />
        Reset
      </Button>
      {/* Status */}
      {saveState === "error" && saveError && (
        <span className="text-[11px] text-destructive truncate max-w-48">
          {saveError}
        </span>
      )}
      {saveState === "saved" && (
        <span className="text-[11px] text-emerald-600">Saved</span>
      )}
    </div>
  );
}
