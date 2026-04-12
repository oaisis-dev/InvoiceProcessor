"use client";

import { Plus, Menu, Grid2x2, MoreVertical } from "lucide-react";

export type SheetName = "invoices" | "lineItems";

interface SheetTab {
  id: SheetName;
  label: string;
}

interface SheetTabsBarProps {
  activeSheet: SheetName;
  onSheetChange: (sheet: SheetName) => void;
  sheets: SheetTab[];
}

export function SheetTabsBar({
  activeSheet,
  onSheetChange,
  sheets,
}: SheetTabsBarProps) {
  return (
    <div
      className="flex shrink-0 items-center border-b bg-white px-1"
      style={{ height: 36, borderColor: "#e5e7eb" }}
    >
      {/* Left controls */}
      <button
        className="flex items-center justify-center rounded-sm hover:bg-[#f1f3f4]"
        style={{ width: 28, height: 28 }}
      >
        <Plus size={16} className="text-[#5f6368]" />
      </button>
      <button
        className="flex items-center justify-center rounded-sm hover:bg-[#f1f3f4]"
        style={{ width: 28, height: 28 }}
      >
        <Menu size={16} className="text-[#5f6368]" />
      </button>

      {/* Sheet tabs */}
      <div className="ml-1 flex items-end">
        {sheets.map((sheet) => {
          const isActive = activeSheet === sheet.id;
          return (
            <button
              key={sheet.id}
              onClick={() => onSheetChange(sheet.id)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-t-sm transition-colors"
              style={{
                fontSize: 13,
                fontWeight: isActive ? 500 : 400,
                color: isActive ? "#0b6e4f" : "#5f6368",
                backgroundColor: isActive ? "white" : "transparent",
                borderBottom: isActive ? "2px solid #0b6e4f" : "2px solid transparent",
              }}
              onMouseEnter={(e) => {
                if (!isActive) e.currentTarget.style.backgroundColor = "#f1f3f4";
              }}
              onMouseLeave={(e) => {
                if (!isActive) e.currentTarget.style.backgroundColor = "transparent";
              }}
            >
              <Grid2x2 size={12} style={{ color: "#0b6e4f" }} />
              <span>{sheet.label}</span>
              <MoreVertical size={14} className="text-[#80868b]" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
