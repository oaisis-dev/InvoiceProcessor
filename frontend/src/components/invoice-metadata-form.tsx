"use client";

import { useState, useCallback, useRef } from "react";
import { Save, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { ConfidenceIndicator } from "@/components/confidence-indicator";
import {
  GlassCard,
  GlassCardHeader,
  GlassCardContent,
} from "@/components/ui/glass-card";
import { updateInvoice } from "@/lib/api-client";
import type { Invoice } from "@/types/database";

interface InvoiceMetadataFormProps {
  invoice: Invoice;
  onSave: (updated: Invoice) => void;
}

type EditableField = {
  key: keyof Invoice;
  label: string;
  type: "text" | "number" | "date";
  confidenceKey: string;
};

const EDITABLE_FIELDS: EditableField[] = [
  { key: "vendor_name", label: "Vendor Name", type: "text", confidenceKey: "vendor_name" },
  { key: "invoice_number", label: "Invoice Number", type: "text", confidenceKey: "invoice_number" },
  { key: "invoice_date", label: "Invoice Date", type: "date", confidenceKey: "invoice_date" },
  { key: "total_amount", label: "Total Amount", type: "number", confidenceKey: "total_amount" },
];

function getConfidence(
  scores: Record<string, unknown> | null,
  key: string
): number | null {
  if (!scores) return null;
  const value = scores[key];
  if (typeof value === "number") return value;
  return null;
}

function formatFieldValue(value: unknown, type: string): string {
  if (value == null) return "";
  if (type === "date" && typeof value === "string") {
    // Convert ISO date string to YYYY-MM-DD for date input
    const dateOnly = value.split("T")[0];
    return dateOnly ?? "";
  }
  return String(value);
}

export function InvoiceMetadataForm({ invoice, onSave }: InvoiceMetadataFormProps) {
  const [formValues, setFormValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const field of EDITABLE_FIELDS) {
      initial[field.key] = formatFieldValue(invoice[field.key], field.type);
    }
    return initial;
  });
  const [isSaving, setIsSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const handleFieldChange = useCallback(
    (key: string, value: string) => {
      setFormValues((prev) => ({ ...prev, [key]: value }));
      setIsDirty(true);
    },
    []
  );

  const handleSave = useCallback(async () => {
    setIsSaving(true);
    try {
      const updates: Partial<Invoice> = {};

      for (const field of EDITABLE_FIELDS) {
        const rawValue = formValues[field.key];

        if (field.type === "number") {
          const parsed = rawValue ? parseFloat(rawValue) : null;
          (updates as Record<string, unknown>)[field.key] = parsed;
        } else if (field.type === "date") {
          (updates as Record<string, unknown>)[field.key] = rawValue || null;
        } else {
          (updates as Record<string, unknown>)[field.key] = rawValue || null;
        }
      }

      const updated = await updateInvoice(invoice.id, updates);
      onSave(updated);
      setIsDirty(false);
      toast.success("Invoice metadata updated successfully");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to update invoice";
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  }, [formValues, invoice.id, onSave]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (isDirty) {
          handleSave();
        }
      }
    },
    [isDirty, handleSave]
  );

  return (
    <GlassCard>
      <GlassCardHeader>
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-foreground">
            Invoice Details
          </h3>
          {isDirty && (
            <Button
              size="sm"
              onClick={handleSave}
              disabled={isSaving}
            >
              {isSaving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Save className="size-4" />
              )}
              {isSaving ? "Saving..." : "Save Changes"}
            </Button>
          )}
        </div>
      </GlassCardHeader>
      <GlassCardContent>
        <form
          ref={formRef}
          onSubmit={(e) => {
            e.preventDefault();
            if (isDirty) handleSave();
          }}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2"
        >
          {EDITABLE_FIELDS.map((field) => {
            const confidence = getConfidence(
              invoice.confidence_scores,
              field.confidenceKey
            );

            return (
              <div key={field.key} className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <Label htmlFor={`field-${field.key}`}>{field.label}</Label>
                  {confidence !== null && (
                    <ConfidenceIndicator
                      confidence={confidence}
                      showLabel
                    />
                  )}
                </div>
                <Input
                  id={`field-${field.key}`}
                  type={field.type === "number" ? "number" : field.type === "date" ? "date" : "text"}
                  step={field.type === "number" ? "0.01" : undefined}
                  value={formValues[field.key] ?? ""}
                  onChange={(e) => handleFieldChange(field.key, e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={`Enter ${field.label.toLowerCase()}`}
                />
              </div>
            );
          })}
        </form>
      </GlassCardContent>
    </GlassCard>
  );
}
