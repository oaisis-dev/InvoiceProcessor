"use client";

/**
 * ConfigureFieldsSheet — Phase 6 (read-only shell).
 *
 * Slides in from the right on the review page. Fetches the BFF's
 * /api/invoices/[id]/field-mapping aggregate (org_sections + org_fields +
 * org_mappings + system_fields) and groups the org's canonical fields by
 * their section. At the bottom, shows literal PDF labels the extractor
 * couldn't bind to any canonical field ("Unbound in extraction" strip),
 * sourced from the invoice's `normalized_document.details.extra_fields`.
 *
 * Phase 7 adds editing (expand row, add field, bind to unbound label, create
 * section); Phase 8 replaces the form's hardcoded DEFAULT_SECTIONS with the
 * same section-derived grouping used here.
 */

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import type { InvoiceWithLineItems } from "@/types/database";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface OrgSection {
  id: string;
  key: string;
  display_name: string;
  sort_order: number;
  is_active: boolean;
  is_system: boolean;
}

interface OrgField {
  id: string;
  org_id: string;
  section_type: string;
  field_key: string;
  display_name: string;
  value_type_id: string;
  is_active: boolean;
}

interface OrgMapping {
  id: string;
  org_id: string;
  canonical_field_id: string;
  match_value: string;
  is_active: boolean;
  is_ignored: boolean;
}

interface FieldMappingResponse {
  org_fields: OrgField[];
  org_mappings: OrgMapping[];
  org_sections: OrgSection[];
}

interface ConfigureFieldsSheetProps {
  invoice: InvoiceWithLineItems | null;
  invoiceId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// ---------------------------------------------------------------------------
// Unbound-label derivation
// ---------------------------------------------------------------------------

/**
 * Unbound PDF labels live in `normalized_document.details.extra_fields`
 * (post-Phase-0b shape). Pre-Phase-0b rows are tagged `_legacy_shape` on
 * `raw_extraction` and have no extras surfaced here.
 */
export function extractUnboundLabels(
  invoice: InvoiceWithLineItems | null,
): Array<{ label: string; value: string }> {
  if (!invoice) return [];
  const normalized = invoice.normalized_document as
    | Record<string, unknown>
    | null;
  if (!normalized || typeof normalized !== "object") return [];
  const details = normalized.details as Record<string, unknown> | undefined;
  if (!details || typeof details !== "object") return [];
  const extras = details.extra_fields as
    | Record<string, unknown>
    | undefined;
  if (!extras || typeof extras !== "object") return [];

  return Object.entries(extras)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([label, v]) => ({
      label,
      value: typeof v === "string" ? v : JSON.stringify(v),
    }));
}

// ---------------------------------------------------------------------------
// Section grouping
// ---------------------------------------------------------------------------

interface SectionWithFields {
  section: OrgSection;
  fields: OrgField[];
}

export function groupFieldsBySection(
  sections: OrgSection[],
  fields: OrgField[],
): SectionWithFields[] {
  const activeSections = sections
    .filter((s) => s.is_active)
    .sort((a, b) => a.sort_order - b.sort_order);

  const byKey = new Map<string, OrgField[]>();
  for (const f of fields) {
    if (!f.is_active) continue;
    const key = f.section_type.toLowerCase();
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key)!.push(f);
  }

  return activeSections.map((section) => ({
    section,
    fields: (byKey.get(section.key.toLowerCase()) ?? []).sort((a, b) =>
      a.display_name.localeCompare(b.display_name),
    ),
  }));
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function ConfigureFieldsSheet({
  invoice,
  invoiceId,
  open,
  onOpenChange,
}: ConfigureFieldsSheetProps) {
  const { data, isLoading, isError } = useQuery<FieldMappingResponse>({
    queryKey: ["field-mapping", invoiceId],
    queryFn: async () => {
      if (!invoiceId) {
        throw new Error("No invoice selected");
      }
      const res = await fetch(`/api/invoices/${invoiceId}/field-mapping`);
      if (!res.ok) throw new Error("Failed to load field mapping");
      return res.json();
    },
    enabled: open && !!invoiceId,
    staleTime: 30_000,
  });

  const grouped = useMemo(
    () =>
      data
        ? groupFieldsBySection(data.org_sections ?? [], data.org_fields ?? [])
        : [],
    [data],
  );

  const unbound = useMemo(() => extractUnboundLabels(invoice), [invoice]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-[620px] flex flex-col gap-0 p-0"
      >
        <SheetHeader className="border-b px-6 py-4">
          <SheetTitle>Configure fields</SheetTitle>
          <SheetDescription>
            Canonical fields for this organisation, grouped by section.
            Read-only in this release — editing arrives in Phase 7.
          </SheetDescription>
        </SheetHeader>

        {isLoading ? (
          <div className="flex flex-1 items-center justify-center">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : isError ? (
          <div className="flex flex-1 items-center justify-center px-6 text-center text-sm text-muted-foreground">
            Couldn&apos;t load the field list. Try reopening the panel.
          </div>
        ) : (
          <ScrollArea className="flex-1">
            <div className="px-6 py-4 space-y-6">
              {grouped.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No sections configured yet.
                </p>
              ) : (
                grouped.map(({ section, fields }) => (
                  <SectionBlock
                    key={section.id}
                    section={section}
                    fields={fields}
                  />
                ))
              )}
            </div>

            <div className="border-t px-6 py-4">
              <div className="mb-2 flex items-center justify-between">
                <h4 className="text-sm font-medium text-foreground">
                  Unbound in extraction
                </h4>
                <span className="text-xs text-muted-foreground">
                  {unbound.length} label{unbound.length === 1 ? "" : "s"}
                </span>
              </div>
              {unbound.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No unbound labels on this invoice. Every extracted label
                  matched a canonical field.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {unbound.map(({ label, value }) => (
                    <li
                      key={label}
                      className="flex items-start justify-between gap-3 rounded border border-border/60 bg-muted/30 px-3 py-2 text-sm"
                    >
                      <span className="font-medium text-foreground">
                        {label}
                      </span>
                      <span className="truncate text-muted-foreground">
                        {value}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </ScrollArea>
        )}
      </SheetContent>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function SectionBlock({
  section,
  fields,
}: {
  section: OrgSection;
  fields: OrgField[];
}) {
  return (
    <section>
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          {section.display_name}
        </h3>
        {section.is_system ? (
          <Badge variant="outline" className="h-4 px-1 py-0 text-[10px]">
            System
          </Badge>
        ) : null}
      </div>
      {fields.length === 0 ? (
        <p className="pl-2 text-xs text-muted-foreground">
          No fields in this section.
        </p>
      ) : (
        <ul className="space-y-1">
          {fields.map((f) => (
            <li
              key={f.id}
              className="flex items-center justify-between rounded border border-border/60 bg-background px-3 py-2 text-sm"
            >
              <div className="min-w-0">
                <span className="font-medium text-foreground">
                  {f.display_name}
                </span>
                <span className="ml-2 text-xs text-muted-foreground">
                  {f.field_key}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
