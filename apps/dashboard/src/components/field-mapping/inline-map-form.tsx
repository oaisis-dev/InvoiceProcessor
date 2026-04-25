"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/lib/toast";
import type { OrgField, SectionType } from "@/lib/invoice/field-mapping-utils";

interface InlineMapFormProps {
  rawLabel: string;
  sectionType: SectionType;
  sampleValue: string;
  orgFields: OrgField[];
  vendorName: string | null;
  onCancel: () => void;
  onCreated: () => void;
}

export function InlineMapForm({
  rawLabel,
  sectionType,
  sampleValue,
  orgFields,
  vendorName,
  onCancel,
  onCreated,
}: InlineMapFormProps) {
  const [selectedFieldId, setSelectedFieldId] = useState("");
  const [matchMode, setMatchMode] = useState("exact");
  const [vendorScope, setVendorScope] = useState<"all" | "vendor">("all");
  const [submitting, setSubmitting] = useState(false);

  const filteredFields = orgFields.filter(
    (f) => f.section_type === sectionType && f.is_active
  );

  async function handleSubmit() {
    if (!selectedFieldId) {
      toast.error("Select a target field.");
      return;
    }

    setSubmitting(true);
    try {
      const body: Record<string, unknown> = {
        canonical_field_id: selectedFieldId,
        section_type: sectionType,
        match_mode: matchMode,
        match_value: rawLabel,
        is_active: true,
        is_ignored: false,
      };
      if (vendorScope === "vendor" && vendorName) {
        body.vendor_name_pattern = vendorName;
      }

      const res = await fetch("/api/settings/data-model/mappings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => null);
        toast.error(data?.detail ?? "Failed to create mapping.");
        return;
      }

      const field = filteredFields.find((f) => f.id === selectedFieldId);
      toast.success(
        `Mapped "${rawLabel}" → ${field?.field_key ?? "field"}. Future invoices will use this mapping.`
      );
      onCreated();
    } catch {
      toast.error("Request failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-3 mb-2 rounded-md border border-border bg-muted/20 p-3 space-y-3">
      <p className="text-xs font-medium">
        Map &ldquo;{rawLabel}&rdquo; to a canonical field
        {sampleValue && (
          <span className="ml-1 text-muted-foreground">
            (sample: <span className="font-mono">{sampleValue}</span>)
          </span>
        )}
      </p>

      <div className="space-y-2">
        <div className="space-y-1">
          <Label className="text-xs">Target field</Label>
          <Select value={selectedFieldId} onValueChange={setSelectedFieldId}>
            <SelectTrigger className="h-8 text-xs">
              <SelectValue placeholder="Select field..." />
            </SelectTrigger>
            <SelectContent>
              {filteredFields.map((f) => (
                <SelectItem key={f.id} value={f.id} className="text-xs">
                  {f.display_name} ({f.value_type_id})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex gap-4">
          <div className="space-y-1">
            <Label className="text-xs">Match mode</Label>
            <div className="flex gap-2 text-xs">
              {(["exact", "contains", "regex"] as const).map((mode) => (
                <label key={mode} className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="radio"
                    name="matchMode"
                    value={mode}
                    checked={matchMode === mode}
                    onChange={() => setMatchMode(mode)}
                    className="size-3"
                  />
                  {mode.charAt(0).toUpperCase() + mode.slice(1)}
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">Apply to</Label>
            <div className="flex gap-2 text-xs">
              <label className="flex items-center gap-1 cursor-pointer">
                <input
                  type="radio"
                  name="vendorScope"
                  value="all"
                  checked={vendorScope === "all"}
                  onChange={() => setVendorScope("all")}
                  className="size-3"
                />
                All vendors
              </label>
              {vendorName && (
                <label className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="radio"
                    name="vendorScope"
                    value="vendor"
                    checked={vendorScope === "vendor"}
                    onChange={() => setVendorScope("vendor")}
                    className="size-3"
                  />
                  {vendorName} only
                </label>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" className="h-7 text-xs" onClick={handleSubmit} disabled={submitting}>
          {submitting ? "Creating..." : "Create Mapping"}
        </Button>
      </div>
    </div>
  );
}
