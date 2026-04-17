"use client";

import { Menu } from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { UniverAPI } from "@/components/spreadsheet/univer/types";
import { useSpreadsheetCommands } from "./use-spreadsheet-commands";

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface TopMenuBarProps {
  title: string;
  univerAPI: UniverAPI | null;
  onDownload: () => void;
  onBack: () => void;
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  onGroupedDownload?: (groupBy: string) => void;
}

// ---------------------------------------------------------------------------
// Menu trigger button
// ---------------------------------------------------------------------------

function MenuButton({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className="rounded-md px-2.5 py-1 text-[13px] text-[#3c4043] hover:bg-[#f1f3f4] focus:outline-none"
        >
          {label}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[220px]">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function TopMenuBar({
  title,
  univerAPI,
  onDownload,
  onBack,
  sidebarOpen,
  onToggleSidebar,
  onGroupedDownload,
}: TopMenuBarProps) {
  const cmd = useSpreadsheetCommands(univerAPI);

  return (
    <div
      className="flex shrink-0 items-center border-b bg-white px-3 rounded-t-xl"
      style={{ height: 40, borderColor: "#e5e7eb" }}
    >
      {/* Left side — icon + title */}
      <div className="flex items-center gap-1.5">
        <div
          className="shrink-0 rounded-sm"
          style={{
            width: 16,
            height: 16,
            background: "linear-gradient(135deg, #0b6e4f, #14a67a)",
          }}
        />
        <button
          className="flex items-center justify-center rounded-sm hover:bg-[#f1f3f4]"
          style={{ width: 28, height: 28 }}
          onClick={onBack}
          title="Back to invoices"
        >
          <Menu size={16} className="text-[#80868b]" />
        </button>
        <input
          type="text"
          readOnly
          value={title}
          className="border-none bg-transparent text-sm font-medium text-[#202124] outline-none"
          style={{ width: Math.max(180, title.length * 7.5) }}
        />
      </div>

      {/* Middle — menus */}
      <div className="ml-4 flex items-center">
        {/* ── File ── */}
        <MenuButton label="File">
          <DropdownMenuItem onClick={onDownload}>
            Download as .xlsx
            <span className="ml-auto pl-4 text-xs text-muted-foreground">⌘⇧E</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => onGroupedDownload?.("vendor")}>
            Group by Vendor (ZIP)
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => onGroupedDownload?.("category")}>
            Group by Category (ZIP)
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => onGroupedDownload?.("date")}>
            Group by Date (ZIP)
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={cmd.print}>
            Print
            <span className="ml-auto pl-4 text-xs text-muted-foreground">⌘P</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onBack}>
            Close
          </DropdownMenuItem>
        </MenuButton>

        {/* ── Edit ── */}
        <MenuButton label="Edit">
          <DropdownMenuItem onClick={cmd.undo}>
            Undo
            <span className="ml-auto pl-4 text-xs text-muted-foreground">⌘Z</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={cmd.redo}>
            Redo
            <span className="ml-auto pl-4 text-xs text-muted-foreground">⌘⇧Z</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={cmd.cut}>
            Cut
            <span className="ml-auto pl-4 text-xs text-muted-foreground">⌘X</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={cmd.copy}>
            Copy
            <span className="ml-auto pl-4 text-xs text-muted-foreground">⌘C</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={cmd.paste}>
            Paste
            <span className="ml-auto pl-4 text-xs text-muted-foreground">⌘V</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={cmd.findReplace}>
            Find & Replace
            <span className="ml-auto pl-4 text-xs text-muted-foreground">⌘F</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={cmd.selectAll}>
            Select All
            <span className="ml-auto pl-4 text-xs text-muted-foreground">⌘A</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={cmd.insertRowAbove}>
            Insert Row Above
          </DropdownMenuItem>
          <DropdownMenuItem onClick={cmd.insertRowBelow}>
            Insert Row Below
          </DropdownMenuItem>
          <DropdownMenuItem onClick={cmd.insertColumnLeft}>
            Insert Column Left
          </DropdownMenuItem>
          <DropdownMenuItem onClick={cmd.insertColumnRight}>
            Insert Column Right
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={cmd.deleteRows}>
            Delete Selected Rows
          </DropdownMenuItem>
          <DropdownMenuItem onClick={cmd.deleteColumns}>
            Delete Selected Columns
          </DropdownMenuItem>
        </MenuButton>

        {/* ── View ── */}
        <MenuButton label="View">
          {onToggleSidebar && (
            <>
              <DropdownMenuItem onClick={onToggleSidebar}>
                {sidebarOpen ? "Hide Invoice List" : "Show Invoice List"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem onClick={cmd.freezeTopRow}>
            Freeze Top Row
          </DropdownMenuItem>
          <DropdownMenuItem onClick={cmd.freezeFirstColumn}>
            Freeze First Column
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={cmd.zoomIn}>
            Zoom In
            <span className="ml-auto pl-4 text-xs text-muted-foreground">⌘+</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={cmd.zoomOut}>
            Zoom Out
            <span className="ml-auto pl-4 text-xs text-muted-foreground">⌘-</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={cmd.resetZoom}>
            Reset Zoom
            <span className="ml-auto pl-4 text-xs text-muted-foreground">⌘0</span>
          </DropdownMenuItem>
        </MenuButton>

        {/* ── Tools ── */}
        <MenuButton label="Tools">
          <DropdownMenuItem onClick={cmd.sort}>
            Sort Range...
          </DropdownMenuItem>
          <DropdownMenuItem onClick={cmd.filter}>
            Create Filter
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={cmd.dataValidation}>
            Data Validation...
          </DropdownMenuItem>
          <DropdownMenuItem onClick={cmd.conditionalFormatting}>
            Conditional Formatting...
          </DropdownMenuItem>
        </MenuButton>

        {/* ── Remove ── */}
        <MenuButton label="Remove">
          <DropdownMenuItem onClick={cmd.clearCellContents}>
            Clear Cell Contents
            <span className="ml-auto pl-4 text-xs text-muted-foreground">⌫</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={cmd.clearFormatting}>
            Clear Formatting
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={cmd.deleteRows}>
            Remove Selected Rows
          </DropdownMenuItem>
          <DropdownMenuItem onClick={cmd.deleteColumns}>
            Remove Selected Columns
          </DropdownMenuItem>
        </MenuButton>

        {/* ── Automations ── */}
        <MenuButton label="Automations">
          <DropdownMenuItem onClick={onDownload}>
            Extract Data
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled>
            Apply Mapping Template
          </DropdownMenuItem>
          <DropdownMenuItem disabled>
            Schedule Export
          </DropdownMenuItem>
        </MenuButton>

        {/* ── Help ── */}
        <MenuButton label="Help">
          <DropdownMenuItem
            onClick={() => {
              toast.info("Keyboard Shortcuts", {
                description:
                  "⌘Z Undo · ⌘⇧Z Redo · ⌘X Cut · ⌘C Copy · ⌘V Paste · ⌘F Find · ⌘A Select All · ⌫ Clear · Tab Next · Enter Below · F2 Edit · Esc Cancel",
                duration: 8000,
              });
            }}
          >
            Keyboard Shortcuts
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled>
            About Invoice Intelligence
          </DropdownMenuItem>
        </MenuButton>
      </div>

      {/* Right side — help link */}
      <div className="ml-auto flex items-center gap-1">
        <button
          className="ml-1 rounded-sm px-2 py-1 hover:bg-[#f1f3f4]"
          style={{ fontSize: 13, color: "#3c4043" }}
          onClick={onBack}
        >
          Back to Invoices
        </button>
      </div>
    </div>
  );
}
