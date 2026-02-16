"use client";

import { useCallback } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfidenceIndicator } from "@/components/confidence-indicator";
import {
  GlassCard,
  GlassCardHeader,
  GlassCardContent,
} from "@/components/ui/glass-card";
import { cn } from "@/lib/utils";
import type { Invoice } from "@/types/database";

export type EditableInvoiceMetadataField =
  | "vendor_name"
  | "invoice_number"
  | "invoice_date"
  | "total_amount";

export type InvoiceMetadataValues = Pick<Invoice, EditableInvoiceMetadataField>;

type EditableFieldConfig = {
  key: EditableInvoiceMetadataField;
  label: string;
  type: "text" | "number" | "date";
  confidenceKey: string;
};

export const EDITABLE_METADATA_FIELDS: EditableFieldConfig[] = [
  {
    key: "vendor_name",
    label: "Vendor Name",
    type: "text",
    confidenceKey: "vendor_name",
  },
  {
    key: "invoice_number",
    label: "Invoice Number",
    type: "text",
    confidenceKey: "invoice_number",
  },
  {
    key: "invoice_date",
    label: "Invoice Date",
    type: "date",
    confidenceKey: "invoice_date",
  },
  {
    key: "total_amount",
    label: "Total Amount",
    type: "number",
    confidenceKey: "total_amount",
  },
];

interface InvoiceMetadataFormProps {
  invoice: Invoice;
  values: InvoiceMetadataValues;
  dirtyFields: Set<EditableInvoiceMetadataField>;
  onFieldChange: (field: EditableInvoiceMetadataField, value: string) => void;
}

function getConfidence(
  scores: Record<string, unknown> | null,
  key: string
): number | null {
  if (!scores) return null;
  const value = scores[key];
  if (typeof value === "number") return value;
  return null;
}

function formatFieldValue(value: unknown, type: "text" | "number" | "date"): string {
  if (value == null) return "";
  if (type === "date" && typeof value === "string") {
    return value.split("T")[0] ?? "";
  }
  return String(value);
}

export function InvoiceMetadataForm({
  invoice,
  values,
  dirtyFields,
  onFieldChange,
}: InvoiceMetadataFormProps) {
  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
    }
  }, []);

  return (
    <GlassCard>
      <GlassCardHeader>
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-foreground">Invoice Details</h3>
          {dirtyFields.size > 0 && (
            <span className="text-xs font-medium text-amber-700">
              {dirtyFields.size} unsaved change{dirtyFields.size === 1 ? "" : "s"}
            </span>
          )}
        </div>
      </GlassCardHeader>
      <GlassCardContent>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {EDITABLE_METADATA_FIELDS.map((field) => {
            const confidence = getConfidence(invoice.confidence_scores, field.confidenceKey);
            const isDirty = dirtyFields.has(field.key);

            return (
              <div key={field.key} className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <Label htmlFor={`field-${field.key}`}>{field.label}</Label>
                  {confidence !== null && <ConfidenceIndicator confidence={confidence} showLabel />}
                  {isDirty && (
                    <span className="text-[11px] font-medium text-amber-700">Changed</span>
                  )}
                </div>
                <Input
                  id={`field-${field.key}`}
                  type={field.type}
                  step={field.type === "number" ? "0.01" : undefined}
                  value={formatFieldValue(values[field.key], field.type)}
                  onChange={(e) => onFieldChange(field.key, e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={`Enter ${field.label.toLowerCase()}`}
                  className={cn(isDirty && "border-amber-400")}
                />
              </div>
            );
          })}
        </div>
      </GlassCardContent>
    </GlassCard>
  );
}
