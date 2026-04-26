"use client";

import { useState, useRef, useCallback } from "react";
import { toast } from "@/lib/toast";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { UniverAPI } from "@/components/spreadsheet/univer/types";
import { useSpreadsheetCommands } from "./use-spreadsheet-commands";
import { ConnectDataModal } from "./connect-data-modal";

// ---------------------------------------------------------------------------
// Icon color palette — deterministic based on title length
// ---------------------------------------------------------------------------

const ICON_COLORS: [string, string][] = [
  ["#0b6e4f", "#14a67a"],
  ["#6366f1", "#818cf8"],
  ["#e11d48", "#fb7185"],
  ["#ea580c", "#fb923c"],
  ["#0284c7", "#38bdf8"],
  ["#7c3aed", "#a78bfa"],
  ["#059669", "#34d399"],
  ["#d97706", "#fbbf24"],
  ["#dc2626", "#f87171"],
  ["#2563eb", "#60a5fa"],
];

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface TopMenuBarProps {
  title: string;
  univerAPI: UniverAPI | null;
  onDownload: () => void;
  onExportValues?: () => void;
  onExportFormulas?: () => void;
  onSaveToFiles?: () => void;
  onBack: () => void;
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  onGroupedDownload?: (groupBy: string) => void;
  onTitleChange?: (newTitle: string) => void;
}

// ---------------------------------------------------------------------------
// Menu trigger button
// ---------------------------------------------------------------------------

/**
 * MenuButton that participates in a shared menu-bar: click to open,
 * hover to switch between menus. Only one menu open at a time.
 */
function MenuButton({
  label,
  disabled,
  children,
  activeMenu,
  onActivate,
  onCancelClose,
}: {
  label: string;
  disabled?: boolean;
  children?: React.ReactNode;
  activeMenu: string | null;
  onActivate: (label: string | null) => void;
  onCancelClose?: () => void;
}) {
  const isOpen = activeMenu === label;

  if (disabled) {
    return (
      <button
        className="rounded-md px-2.5 py-1 text-[13px] text-[#9aa0a6] cursor-default"
        disabled
      >
        {label}
      </button>
    );
  }

  return (
    <DropdownMenu
      open={isOpen}
      onOpenChange={(next) => onActivate(next ? label : null)}
    >
      <DropdownMenuTrigger asChild>
        <button
          onClick={() => onActivate(isOpen ? null : label)}
          onMouseEnter={() => onActivate(label)}
          className="rounded-md px-2.5 py-1 text-[13px] text-[#3c4043] hover:bg-[#e8eaed] active:bg-[#dfe1e5] data-[state=open]:bg-[#e8eaed] focus:outline-none transition-colors"
        >
          {label}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="min-w-[220px]"
        onMouseEnter={() => onCancelClose?.()}
        onMouseLeave={() => onActivate(null)}
      >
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
  onExportValues,
  onExportFormulas,
  onSaveToFiles,
  onBack,
  sidebarOpen,
  onToggleSidebar,
  onTitleChange,
}: TopMenuBarProps) {
  const cmd = useSpreadsheetCommands(univerAPI);
  const [editingTitle, setEditingTitle] = useState(false);
  const [localTitle, setLocalTitle] = useState(title);
  const [connectDataOpen, setConnectDataOpen] = useState(false);
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(null);

  const activateMenu = useCallback((menu: string | null) => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setActiveMenu(menu);
  }, []);

  const scheduleClose = useCallback(() => {
    closeTimer.current = setTimeout(() => setActiveMenu(null), 200);
  }, []);

  const cancelClose = useCallback(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);

  const handleTitleBlur = () => {
    setEditingTitle(false);
    if (localTitle.trim() && localTitle !== title) {
      onTitleChange?.(localTitle.trim());
    }
  };

  const handleTitleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      (e.target as HTMLInputElement).blur();
    }
    if (e.key === "Escape") {
      setLocalTitle(title);
      setEditingTitle(false);
    }
  };

  return (
    <>
      <div
        className="flex shrink-0 items-center border-b bg-white px-3 rounded-t-xl"
        style={{ height: 40, borderColor: "#e5e7eb" }}
      >
        {/* Left side — icon + editable title */}
        <div className="flex items-center gap-2">
          <div
            className="size-5 shrink-0 rounded"
            style={{
              background: `linear-gradient(135deg, ${ICON_COLORS[Math.abs(title.length * 7) % ICON_COLORS.length][0]}, ${ICON_COLORS[Math.abs(title.length * 7) % ICON_COLORS.length][1]})`,
            }}
          />
          <input
            type="text"
            value={localTitle}
            onChange={(e) => setLocalTitle(e.target.value)}
            onFocus={() => setEditingTitle(true)}
            onBlur={handleTitleBlur}
            onKeyDown={handleTitleKeyDown}
            className={`border-none bg-transparent text-sm font-medium text-[#202124] outline-none transition-all ${
              editingTitle
                ? "ring-1 ring-primary/40 rounded px-1.5 -ml-1.5"
                : "hover:bg-[#f1f3f4] rounded px-1.5 -ml-1.5"
            }`}
            style={{ width: Math.max(180, localTitle.length * 7.5 + 20) }}
          />
        </div>

        {/* Middle — menus */}
        <div
          className="ml-4 flex items-center"
          onMouseLeave={scheduleClose}
        >
          {/* ── File ── */}
          <MenuButton label="File" activeMenu={activeMenu} onActivate={activateMenu} onCancelClose={cancelClose}>
            <DropdownMenuItem
              onClick={() => {
                toast.success("Copy created");
              }}
            >
              Make a copy
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setConnectDataOpen(true)}>
              Connect real-time data
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onExportValues?.()}>
              Export to Excel
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={onBack}
              className="text-destructive focus:text-destructive"
            >
              Delete File
            </DropdownMenuItem>
          </MenuButton>

          {/* ── Edit ── */}
          <MenuButton label="Edit" activeMenu={activeMenu} onActivate={activateMenu} onCancelClose={cancelClose}>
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
          <MenuButton label="View" activeMenu={activeMenu} onActivate={activateMenu} onCancelClose={cancelClose}>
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

          {/* ── Tools (grayed out) ── */}
          <MenuButton label="Tools" disabled activeMenu={activeMenu} onActivate={activateMenu} />

          {/* ── Automations (grayed out) ── */}
          <MenuButton label="Automations" disabled activeMenu={activeMenu} onActivate={activateMenu} />
        </div>

        {/* Right side */}
        <div className="ml-auto flex items-center gap-2">
          {onSaveToFiles && (
            <button
              className="rounded-md bg-emerald-600 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-700 transition-colors"
              onClick={onSaveToFiles}
            >
              Save to Files
            </button>
          )}
          <button
            className="rounded-md px-3 py-1 text-xs font-medium text-muted-foreground hover:bg-[#f1f3f4] hover:text-foreground transition-colors"
            onClick={onBack}
          >
            Back to Invoices
          </button>
        </div>
      </div>

      <ConnectDataModal
        open={connectDataOpen}
        onOpenChange={setConnectDataOpen}
      />
    </>
  );
}
