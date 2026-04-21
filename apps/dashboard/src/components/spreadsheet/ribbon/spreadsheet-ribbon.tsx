"use client";

import { Button } from "@/components/ui/button";
import {
  Bold,
  Italic,
  Underline,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Paintbrush,
  Type,
  Clipboard,
  Scissors,
  ClipboardPaste,
  FunctionSquare,
  Calculator,
  Sigma,
  TrendingUp,
  Clock,
  Hash,
  SortAsc,
  SortDesc,
  Filter,
  FileInput,
  FileOutput,
  Search,
  Loader2,
  Save,
  Undo2,
  Redo2,
  RotateCcw,
} from "lucide-react";
import { RibbonTabs } from "./ribbon-tabs";
import type { RibbonTabDef } from "./ribbon-tabs";
import { RibbonPanel } from "./ribbon-panel";
import { RibbonGroup } from "./ribbon-group";
import type { SaveState } from "../action-bar";

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface SpreadsheetRibbonProps {
  // Save / undo / redo actions (passed through from parent)
  saveState: SaveState;
  saveError: string | null;
  canUndo: boolean;
  canRedo: boolean;
  onSave: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onReset: () => void;
  className?: string;
}

// ---------------------------------------------------------------------------
// Icon button helper
// ---------------------------------------------------------------------------

function RibbonButton({
  icon: Icon,
  label,
  onClick,
  disabled,
  active,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  active?: boolean;
}) {
  return (
    <Button
      variant={active ? "secondary" : "ghost"}
      size="icon-xs"
      className="size-7 rounded-md"
      onClick={onClick}
      disabled={disabled}
      title={label}
    >
      <Icon className="size-3.5" />
    </Button>
  );
}

// ---------------------------------------------------------------------------
// Tab panels
// ---------------------------------------------------------------------------

function StartPanel({
  saveState,
  saveError,
  canUndo,
  canRedo,
  onSave,
  onUndo,
  onRedo,
  onReset,
}: Omit<SpreadsheetRibbonProps, "className">) {
  return (
    <RibbonPanel>
      {/* Save & History */}
      <RibbonGroup label="File">
        <Button
          size="xs"
          className="h-7 text-xs px-2.5"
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
        <RibbonButton icon={Undo2} label="Undo (Ctrl+Z)" onClick={onUndo} disabled={!canUndo} />
        <RibbonButton icon={Redo2} label="Redo (Ctrl+Shift+Z)" onClick={onRedo} disabled={!canRedo} />
        <RibbonButton
          icon={RotateCcw}
          label="Reset to last saved"
          onClick={onReset}
          disabled={saveState === "idle" && !canUndo}
        />
        {saveState === "error" && saveError && (
          <span className="text-[10px] text-destructive truncate max-w-32">{saveError}</span>
        )}
        {saveState === "saved" && (
          <span className="text-[10px] text-emerald-600">Saved</span>
        )}
      </RibbonGroup>

      {/* Clipboard */}
      <RibbonGroup label="Clipboard">
        <RibbonButton icon={ClipboardPaste} label="Paste" />
        <RibbonButton icon={Scissors} label="Cut" />
        <RibbonButton icon={Clipboard} label="Copy" />
      </RibbonGroup>

      {/* Font */}
      <RibbonGroup label="Font">
        <RibbonButton icon={Bold} label="Bold" />
        <RibbonButton icon={Italic} label="Italic" />
        <RibbonButton icon={Underline} label="Underline" />
        <RibbonButton icon={Paintbrush} label="Fill Color" />
        <RibbonButton icon={Type} label="Font Color" />
      </RibbonGroup>

      {/* Alignment */}
      <RibbonGroup label="Alignment" separator={false}>
        <RibbonButton icon={AlignLeft} label="Align Left" />
        <RibbonButton icon={AlignCenter} label="Align Center" />
        <RibbonButton icon={AlignRight} label="Align Right" />
      </RibbonGroup>
    </RibbonPanel>
  );
}

function FormulasPanel() {
  return (
    <RibbonPanel>
      {/* Insert Function */}
      <RibbonGroup label="Function Library">
        <RibbonButton icon={FunctionSquare} label="Insert Function" />
        <RibbonButton icon={Sigma} label="AutoSum" />
        <RibbonButton icon={Calculator} label="Financial" />
        <RibbonButton icon={TrendingUp} label="Statistical" />
      </RibbonGroup>

      {/* More Functions */}
      <RibbonGroup label="More Functions">
        <RibbonButton icon={Clock} label="Date & Time" />
        <RibbonButton icon={Hash} label="Math & Trig" />
        <RibbonButton icon={Search} label="Lookup & Reference" />
      </RibbonGroup>

      {/* Calculation */}
      <RibbonGroup label="Calculation" separator={false}>
        <Button variant="ghost" size="xs" className="h-7 text-xs px-2">
          <Calculator className="size-3 mr-1" />
          Calculate Now
        </Button>
      </RibbonGroup>
    </RibbonPanel>
  );
}

function DataPanel() {
  return (
    <RibbonPanel>
      {/* Sort & Filter */}
      <RibbonGroup label="Sort & Filter">
        <RibbonButton icon={SortAsc} label="Sort A to Z" />
        <RibbonButton icon={SortDesc} label="Sort Z to A" />
        <RibbonButton icon={Filter} label="Filter" />
      </RibbonGroup>

      {/* Data Tools */}
      <RibbonGroup label="Data Tools">
        <Button variant="ghost" size="xs" className="h-7 text-xs px-2">
          <Search className="size-3 mr-1" />
          Find & Replace
        </Button>
      </RibbonGroup>

      {/* Import / Export */}
      <RibbonGroup label="Get & Transform" separator={false}>
        <RibbonButton icon={FileInput} label="Import" />
        <RibbonButton icon={FileOutput} label="Export" />
      </RibbonGroup>
    </RibbonPanel>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function SpreadsheetRibbon(props: SpreadsheetRibbonProps) {
  const {
    saveState,
    saveError,
    canUndo,
    canRedo,
    onSave,
    onUndo,
    onRedo,
    onReset,
    className,
  } = props;

  const startPanelProps = {
    saveState,
    saveError,
    canUndo,
    canRedo,
    onSave,
    onUndo,
    onRedo,
    onReset,
  };

  const tabs: RibbonTabDef[] = [
    {
      id: "start",
      label: "Start",
      content: <StartPanel {...startPanelProps} />,
    },
    {
      id: "formulas",
      label: "Formulas",
      content: <FormulasPanel />,
    },
    {
      id: "data",
      label: "Data",
      content: <DataPanel />,
    },
  ];

  return <RibbonTabs tabs={tabs} defaultTab="start" className={className} />;
}
