"use client";

/**
 * Lido-style app chrome wrapping the Univer mount. Everything in this file
 * is visual decoration — menus, toolbar buttons (bold/italic/format swatches),
 * the formula bar, the Automations button, and the floating chat bubble are
 * all stubs that either do nothing or show a "Coming soon" dropdown.
 *
 * The two real pieces of behavior are:
 *   1. The primary green "Download .xlsx" button → hits the onDownload
 *      callback from the client shell, which re-runs the export with the
 *      live invoice data.
 *   2. The editable document title, which keeps its value in local state.
 *
 * Children render the actual Univer spreadsheet; the chrome never tries
 * to measure, style, or inject into that subtree.
 */

import { useState, type ReactNode } from "react";
import {
  ChevronDown,
  MessageCircle,
  Menu as MenuIcon,
  MoreHorizontal,
  Search,
  Grid2x2,
  Bold,
  Italic,
  PaintBucket,
  Type,
  AlignLeft,
  Eraser,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import "./univer-theme.css";

interface UniverChromeProps {
  defaultTitle: string;
  onDownload: () => void;
  children: ReactNode;
}

export function UniverChrome({
  defaultTitle,
  onDownload,
  children,
}: UniverChromeProps) {
  const [title, setTitle] = useState(defaultTitle);

  return (
    <div className="export-grid-root">
      <TopHeader title={title} onTitleChange={setTitle} />
      <Toolbar onDownload={onDownload} />
      <FormulaBarStub />
      <div className="export-grid-univer-mount">{children}</div>
      <ChatBubbleStub />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Top header (44px)
// ---------------------------------------------------------------------------

function TopHeader({
  title,
  onTitleChange,
}: {
  title: string;
  onTitleChange: (v: string) => void;
}) {
  return (
    <div className="export-grid-topbar">
      <div className="export-grid-brand-square" aria-hidden />
      <button
        type="button"
        className="export-grid-icon-stub"
        title="Menu"
        aria-label="Menu"
      >
        <MenuIcon size={16} />
      </button>
      <input
        value={title}
        onChange={(e) => onTitleChange(e.target.value)}
        className="export-grid-title-input"
        aria-label="Document title"
      />
      <MenuBar />
      <div className="export-grid-topbar-right">
        <button type="button" className="export-grid-icon-stub" aria-label="Search">
          <Search size={16} />
        </button>
        <button type="button" className="export-grid-icon-stub" aria-label="Grid">
          <Grid2x2 size={16} />
        </button>
        <button type="button" className="export-grid-icon-stub" aria-label="More">
          <MoreHorizontal size={16} />
        </button>
        <ComingSoonDropdown label="Help & Support" />
        <button type="button" className="export-grid-primary-btn" style={{ marginLeft: 4 }}>
          Share
        </button>
      </div>
    </div>
  );
}

function MenuBar() {
  const items = ["File", "Edit", "View", "Tools", "Automations", "Help"] as const;
  return (
    <div className="export-grid-menubar">
      {items.map((label) => (
        <ComingSoonDropdown key={label} label={label} inline />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Coming-soon dropdown stub
// ---------------------------------------------------------------------------

function ComingSoonDropdown({
  label,
  inline = false,
}: {
  label: string;
  inline?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {inline ? (
          <button type="button">{label}</button>
        ) : (
          <button type="button" className="export-grid-tool-btn">
            {label} <ChevronDown size={12} />
          </button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem disabled>Coming soon</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ---------------------------------------------------------------------------
// Toolbar (48px)
// ---------------------------------------------------------------------------

function Toolbar({ onDownload }: { onDownload: () => void }) {
  return (
    <div className="export-grid-toolbar">
      {/* Primary Download .xlsx split-button */}
      <div style={{ display: "inline-flex", gap: 0 }}>
        <button
          type="button"
          className="export-grid-primary-btn"
          style={{ borderTopRightRadius: 0, borderBottomRightRadius: 0 }}
          onClick={onDownload}
        >
          Download .xlsx
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="export-grid-primary-btn"
              style={{
                borderTopLeftRadius: 0,
                borderBottomLeftRadius: 0,
                borderLeft: "1px solid rgba(255,255,255,0.25)",
                padding: "6px 6px",
              }}
              aria-label="Download options"
            >
              <ChevronDown size={14} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onClick={onDownload}>Download .xlsx</DropdownMenuItem>
            <DropdownMenuItem disabled>
              Download .csv (sheet 1 only)
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="export-grid-divider" />

      <Button variant="ghost" size="sm" className="export-grid-tool-btn">
        Export to Excel
      </Button>

      <div className="export-grid-divider" />

      <button type="button" className="export-grid-tool-btn" aria-label="Currency format">
        $
      </button>
      <button type="button" className="export-grid-tool-btn" aria-label="Percent format">
        %
      </button>
      <button type="button" className="export-grid-tool-btn" aria-label="Number format">
        123 <ChevronDown size={12} />
      </button>
      <button type="button" className="export-grid-tool-btn" aria-label="Clear formatting">
        <Eraser size={14} />
      </button>

      <div className="export-grid-divider" />

      <button type="button" className="export-grid-tool-btn" aria-label="Font family">
        Arial <ChevronDown size={12} />
      </button>
      <button type="button" className="export-grid-tool-btn" aria-label="Font size">
        12 <ChevronDown size={12} />
      </button>

      <div className="export-grid-divider" />

      <button type="button" className="export-grid-tool-btn" aria-label="Bold">
        <Bold size={14} />
      </button>
      <button type="button" className="export-grid-tool-btn" aria-label="Italic">
        <Italic size={14} />
      </button>
      <button type="button" className="export-grid-tool-btn" aria-label="Text color">
        <Type size={14} />
        <span
          style={{
            display: "inline-block",
            width: 10,
            height: 3,
            background: "#202124",
            borderRadius: 1,
            marginLeft: 2,
          }}
        />
      </button>
      <button type="button" className="export-grid-tool-btn" aria-label="Fill color">
        <PaintBucket size={14} />
        <span
          style={{
            display: "inline-block",
            width: 10,
            height: 3,
            background: "#facc15",
            borderRadius: 1,
            marginLeft: 2,
          }}
        />
      </button>
      <button type="button" className="export-grid-tool-btn" aria-label="Borders">
        <Grid2x2 size={14} />
      </button>
      <button type="button" className="export-grid-tool-btn" aria-label="Alignment">
        <AlignLeft size={14} />
      </button>

      {/* Right cluster */}
      <span className="export-grid-divider" style={{ marginLeft: "auto" }} />
      <Button variant="outline" size="sm" className="export-grid-tool-btn">
        Automations
      </Button>
      <span className="export-grid-preview-banner" role="status">
        Preview only — downloaded file reflects the current invoice data, not edits in this grid
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Formula bar stub (32px)
//
// We render a purely decorative Lido-style formula bar here. Univer's own
// formula bar stays visible below it (and is the one that actually drives
// cell editing + formula input). This mirrors Lido's visual hierarchy
// more closely than hiding Univer's bar would.
// ---------------------------------------------------------------------------

function FormulaBarStub() {
  return (
    <div className="export-grid-formula-bar" aria-hidden>
      <Input
        defaultValue="A1"
        className="export-grid-name-box"
        aria-label="Name box"
      />
      <span className="export-grid-divider" />
      <span className="export-grid-fx">fx</span>
      <input
        className="export-grid-formula-input"
        placeholder=""
        aria-label="Formula bar"
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Chat bubble stub
// ---------------------------------------------------------------------------

function ChatBubbleStub() {
  return (
    <button
      type="button"
      className="export-grid-chat-bubble"
      aria-label="Chat"
      onClick={() => {
        /* stub */
      }}
    >
      <MessageCircle size={22} />
    </button>
  );
}
