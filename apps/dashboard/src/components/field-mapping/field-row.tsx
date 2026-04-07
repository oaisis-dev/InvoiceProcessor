"use client";

import { useState } from "react";
import { MoreHorizontal, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { FieldEntry } from "@/lib/invoice/field-mapping-utils";
import { InlineMapForm } from "./inline-map-form";
import { IgnoreConfirmation } from "./ignore-confirmation";
import type { OrgField } from "@/lib/invoice/field-mapping-utils";

const STATUS_DOT: Record<string, string> = {
  mapped: "bg-emerald-500",
  unmapped: "bg-amber-500",
  excluded: "bg-gray-400",
};

interface FieldRowProps {
  entry: FieldEntry;
  orgFields: OrgField[];
  vendorName: string | null;
  onMappingCreated: () => void;
}

export function FieldRow({ entry, orgFields, vendorName, onMappingCreated }: FieldRowProps) {
  const [expandedAction, setExpandedAction] = useState<"map" | "ignore" | null>(null);

  return (
    <div className="group">
      <div className="flex items-center gap-2 px-3 py-1.5 text-xs hover:bg-muted/30">
        {/* Status dot */}
        <span className={`size-2 shrink-0 rounded-full ${STATUS_DOT[entry.status]}`} />

        {/* Raw label */}
        <span
          className={`min-w-0 truncate font-mono ${entry.status === "excluded" ? "line-through text-muted-foreground" : ""}`}
          title={entry.rawLabel}
        >
          {entry.rawLabel}
        </span>

        {/* Mapping arrow + canonical field */}
        {entry.status === "mapped" && entry.canonicalFieldKey && (
          <>
            <ArrowRight className="size-3 shrink-0 text-muted-foreground" />
            <span className="min-w-0 truncate font-medium" title={entry.canonicalDisplayName ?? undefined}>
              {entry.canonicalFieldKey}
            </span>
          </>
        )}

        {entry.status === "unmapped" && (
          <span className="italic text-muted-foreground">(unmapped)</span>
        )}

        {entry.status === "excluded" && (
          <span className="italic text-muted-foreground">(excluded)</span>
        )}

        {/* Spacer */}
        <span className="flex-1" />

        {/* Type badge for mapped fields */}
        {entry.valueTypeId && (
          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
            {entry.valueTypeId}
          </span>
        )}

        {/* Actions */}
        {entry.status === "unmapped" && (
          <div className="flex gap-0.5">
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-[10px]"
              onClick={() => setExpandedAction(expandedAction === "map" ? null : "map")}
            >
              Map
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 w-6 p-0 text-muted-foreground"
              title="Ignore this field"
              onClick={() => setExpandedAction(expandedAction === "ignore" ? null : "ignore")}
            >
              &times;
            </Button>
          </div>
        )}

        {entry.status === "excluded" && (
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-[10px]"
            onClick={() => window.open("/settings/data-model/mappings", "_blank")}
            title="Manage in Settings"
          >
            Manage
          </Button>
        )}

        {entry.status === "mapped" && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 w-6 p-0 opacity-0 group-hover:opacity-100"
              >
                <MoreHorizontal className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="text-xs">
              <DropdownMenuItem>View mapping detail</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => window.open("/settings/data-model/mappings", "_blank")}
              >
                Go to Mappings page
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {/* Expanded inline forms */}
      {expandedAction === "map" && (
        <InlineMapForm
          rawLabel={entry.rawLabel}
          sectionType={entry.sectionType}
          sampleValue={entry.sampleValue}
          orgFields={orgFields}
          vendorName={vendorName}
          onCancel={() => setExpandedAction(null)}
          onCreated={() => {
            setExpandedAction(null);
            onMappingCreated();
          }}
        />
      )}

      {expandedAction === "ignore" && (
        <IgnoreConfirmation
          rawLabel={entry.rawLabel}
          sectionType={entry.sectionType}
          vendorName={vendorName}
          orgFields={orgFields}
          onCancel={() => setExpandedAction(null)}
          onIgnored={() => {
            setExpandedAction(null);
            onMappingCreated();
          }}
        />
      )}
    </div>
  );
}
