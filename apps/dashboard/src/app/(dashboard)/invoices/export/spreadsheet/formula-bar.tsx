"use client";

import { ChevronDown } from "lucide-react";

interface FormulaBarProps {
  cellRef: string;
  cellValue: string;
}

export function FormulaBar({ cellRef, cellValue }: FormulaBarProps) {
  return (
    <div
      className="flex shrink-0 items-center border-b bg-white"
      style={{ height: 28, borderColor: "#e5e7eb" }}
    >
      {/* Cell reference box */}
      <div
        className="flex items-center justify-between border-r px-2"
        style={{
          width: 60,
          height: "100%",
          borderColor: "#e5e7eb",
          fontSize: 12,
          color: "#202124",
        }}
      >
        <span className="font-medium">{cellRef}</span>
        <ChevronDown size={10} className="text-[#80868b]" />
      </div>

      {/* fx symbol */}
      <div
        className="flex items-center px-2"
        style={{ fontSize: 12, color: "#80868b" }}
      >
        <span className="italic font-medium">f</span>
        <span className="text-[10px]" style={{ verticalAlign: "sub" }}>
          x
        </span>
      </div>

      {/* Separator line */}
      <div
        className="shrink-0"
        style={{ width: 1, height: 18, backgroundColor: "#e5e7eb" }}
      />

      {/* Value input */}
      <input
        type="text"
        readOnly
        value={cellValue}
        className="flex-1 border-none bg-transparent px-2 outline-none"
        style={{ fontSize: 12, color: "#202124" }}
      />
    </div>
  );
}
