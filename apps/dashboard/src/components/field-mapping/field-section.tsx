"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { FieldEntry, SectionType } from "@/lib/invoice/field-mapping-utils";

const SECTION_LABELS: Record<SectionType, string> = {
  header: "Header",
  line_item: "Line Items",
  summary: "Summary",
};

interface FieldSectionProps {
  sectionType: SectionType;
  entries: FieldEntry[];
  children: (entry: FieldEntry) => React.ReactNode;
}

export function FieldSection({ sectionType, entries, children }: FieldSectionProps) {
  const unmappedCount = entries.filter((e) => e.status === "unmapped").length;
  const [open, setOpen] = useState(unmappedCount > 0 || entries.length <= 8);

  if (entries.length === 0) return null;

  return (
    <div className="border-b border-border last:border-b-0">
      <button
        type="button"
        className="flex w-full items-center gap-1.5 px-3 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide hover:bg-muted/50"
        onClick={() => setOpen((o) => !o)}
      >
        {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        {SECTION_LABELS[sectionType]}
        <span className="ml-auto font-normal normal-case tracking-normal text-muted-foreground">
          {entries.length} field{entries.length !== 1 ? "s" : ""}
          {unmappedCount > 0 && (
            <span className="ml-1 text-amber-600">{unmappedCount} unmapped</span>
          )}
        </span>
      </button>
      {open && <div className="pb-1">{entries.map(children)}</div>}
    </div>
  );
}
