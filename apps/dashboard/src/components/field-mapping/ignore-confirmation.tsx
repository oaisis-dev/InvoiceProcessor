"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/lib/toast";
import type { OrgField, SectionType } from "@/lib/invoice/field-mapping-utils";

interface IgnoreConfirmationProps {
  rawLabel: string;
  sectionType: SectionType;
  vendorName: string | null;
  orgFields: OrgField[];
  onCancel: () => void;
  onIgnored: () => void;
}

export function IgnoreConfirmation({
  rawLabel,
  sectionType,
  vendorName,
  orgFields,
  onCancel,
  onIgnored,
}: IgnoreConfirmationProps) {
  const [vendorScope, setVendorScope] = useState<"all" | "vendor">("all");
  const [submitting, setSubmitting] = useState(false);

  const placeholderFieldId =
    orgFields.find((f) => f.section_type === sectionType && f.is_active)?.id
    ?? orgFields[0]?.id;

  async function handleIgnore() {
    if (!placeholderFieldId) {
      toast.error("No canonical fields configured. Create a field first in Settings > Data Model > Fields.");
      return;
    }
    setSubmitting(true);
    try {
      const body: Record<string, unknown> = {
        section_type: sectionType,
        match_mode: "exact",
        match_value: rawLabel,
        is_active: true,
        is_ignored: true,
        // canonical_field_id is required by the API (FK constraint). For ignored
        // mappings the field doesn't matter — use first active field in section.
        canonical_field_id: placeholderFieldId,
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
        toast.error(data?.detail ?? "Failed to ignore field.");
        return;
      }

      toast.success(`"${rawLabel}" will be excluded from future invoices.`);
      onIgnored();
    } catch {
      toast.error("Request failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-3 mb-2 rounded-md border border-amber-200 bg-amber-50/50 p-3 space-y-2">
      <p className="text-xs font-medium">
        Ignore &ldquo;{rawLabel}&rdquo;?
      </p>
      <p className="text-xs text-muted-foreground">
        This field will be excluded from normalization for all future invoices.
      </p>

      <div className="flex gap-2 text-xs">
        <label className="flex items-center gap-1 cursor-pointer">
          <input
            type="radio"
            name="ignoreScope"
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
              name="ignoreScope"
              value="vendor"
              checked={vendorScope === "vendor"}
              onChange={() => setVendorScope("vendor")}
              className="size-3"
            />
            {vendorName} only
          </label>
        )}
      </div>

      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          variant="destructive"
          size="sm"
          className="h-7 text-xs"
          onClick={handleIgnore}
          disabled={submitting}
        >
          {submitting ? "Ignoring..." : "Ignore"}
        </Button>
      </div>
    </div>
  );
}
