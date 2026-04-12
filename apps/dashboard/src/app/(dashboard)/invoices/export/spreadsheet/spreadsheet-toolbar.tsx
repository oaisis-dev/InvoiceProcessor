"use client";

import {
  Download,
  ChevronDown,
  Undo2,
  Redo2,
  ExternalLink,
  Filter,
  Bold,
  Italic,
  PaintBucket,
  Grid2x2,
  AlignLeft,
  Clock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface SpreadsheetToolbarProps {
  onDownload: () => void;
}

function Separator() {
  return (
    <div
      className="mx-2 shrink-0"
      style={{ width: 1, height: 22, backgroundColor: "#e5e7eb" }}
    />
  );
}

function ToolbarButton({
  children,
  title,
}: {
  children: React.ReactNode;
  title?: string;
}) {
  return (
    <button
      className="flex items-center justify-center rounded-sm hover:bg-[#f1f3f4]"
      style={{ height: 28, minWidth: 28, padding: "0 4px", color: "#3c4043" }}
      title={title}
    >
      {children}
    </button>
  );
}

export function SpreadsheetToolbar({ onDownload }: SpreadsheetToolbarProps) {
  return (
    <div
      className="flex shrink-0 items-center border-b bg-white px-2"
      style={{ height: 36, borderColor: "#e5e7eb" }}
    >
      {/* Green Download split button */}
      <div className="flex items-center">
        <Button
          onClick={onDownload}
          className="gap-1.5 rounded-l-md rounded-r-none text-white"
          style={{
            backgroundColor: "#0b6e4f",
            height: 28,
            fontSize: 13,
            padding: "0 10px",
          }}
        >
          <Download size={14} />
          Download .xlsx
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              className="rounded-l-none rounded-r-md border-l border-white/30 text-white px-1.5"
              style={{ backgroundColor: "#0b6e4f", height: 28 }}
            >
              <ChevronDown size={14} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onClick={onDownload}>
              Download as .xlsx
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <Separator />

      <ToolbarButton title="Undo">
        <Undo2 size={16} className="text-[#80868b]" />
      </ToolbarButton>
      <ToolbarButton title="Redo">
        <Redo2 size={16} className="text-[#80868b]" />
      </ToolbarButton>

      <Separator />

      <ToolbarButton title="Export to Excel">
        <ExternalLink size={14} className="text-[#5f6368]" />
        <span className="ml-1 text-xs text-[#3c4043]">Export to Excel</span>
      </ToolbarButton>

      <ToolbarButton title="Currency">
        <span className="text-xs font-medium">$</span>
      </ToolbarButton>
      <ToolbarButton title="Percent">
        <span className="text-xs font-medium">%</span>
      </ToolbarButton>
      <ToolbarButton title="Number format">
        <span className="text-xs">123</span>
        <ChevronDown size={10} className="ml-0.5" />
      </ToolbarButton>
      <ToolbarButton title="Filter">
        <Filter size={14} className="text-[#5f6368]" />
      </ToolbarButton>

      <Separator />

      <ToolbarButton title="Font family">
        <span className="text-xs">Arial</span>
        <ChevronDown size={10} className="ml-0.5" />
      </ToolbarButton>
      <ToolbarButton title="Font size">
        <span className="text-xs">12</span>
        <ChevronDown size={10} className="ml-0.5" />
      </ToolbarButton>

      <Separator />

      <ToolbarButton title="Bold">
        <Bold size={14} />
      </ToolbarButton>
      <ToolbarButton title="Italic">
        <Italic size={14} />
      </ToolbarButton>
      <ToolbarButton title="Text color">
        <span className="text-xs font-medium">Tr</span>
        <span
          className="ml-0.5 inline-block"
          style={{
            width: 8,
            height: 8,
            backgroundColor: "#202124",
            borderRadius: 1,
          }}
        />
      </ToolbarButton>
      <ToolbarButton title="Fill color">
        <PaintBucket size={14} />
        <span
          className="ml-0.5 inline-block"
          style={{
            width: 8,
            height: 8,
            backgroundColor: "#fbbc04",
            borderRadius: 1,
          }}
        />
      </ToolbarButton>
      <ToolbarButton title="Borders">
        <Grid2x2 size={14} />
      </ToolbarButton>
      <ToolbarButton title="Alignment">
        <AlignLeft size={14} />
      </ToolbarButton>

      {/* Right cluster */}
      <div className="ml-auto">
        <button
          className="flex items-center gap-1.5 rounded-full border px-3"
          style={{
            height: 28,
            borderColor: "#e5e7eb",
            color: "#0b6e4f",
            fontSize: 13,
          }}
        >
          <Clock size={14} />
          Automations
        </button>
      </div>
    </div>
  );
}
