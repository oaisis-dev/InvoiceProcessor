"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Sheet, Upload, Pencil, ArrowRight } from "lucide-react";
import { TemplateImportDialog } from "@/components/settings/template-import-dialog";

interface ExcelTemplateCardProps {
  filename: string | null;
  fieldsMapped: number;
  fieldsUnmapped: number;
  coveragePercent: number;
}

export function ExcelTemplateCard({
  filename,
  fieldsMapped,
  fieldsUnmapped,
  coveragePercent,
}: ExcelTemplateCardProps) {
  const router = useRouter();
  const [importOpen, setImportOpen] = useState(false);
  const hasTemplate = Boolean(filename);
  const coverage = Math.max(0, Math.min(100, Math.round(coveragePercent)));

  return (
    <section
      aria-labelledby="excel-template-heading"
      className="flex h-full flex-col rounded-xl border border-border bg-card shadow-sm"
    >
      <div className="flex items-start gap-4 border-b border-border px-6 py-5">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Sheet className="size-5" strokeWidth={2.75} aria-hidden="true" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-2">
            <h2
              id="excel-template-heading"
              className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"
            >
              Your Excel template
            </h2>
          </div>
          {hasTemplate ? (
            <p className="mt-1 truncate font-mono text-sm font-medium text-foreground">
              {filename}
            </p>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">
              No template uploaded yet. Upload your chart of accounts to define
              the output structure.
            </p>
          )}
        </div>
      </div>

      {hasTemplate ? (
        <div className="flex-1 space-y-5 px-6 py-5">
          {/* Mapping counts */}
          <div className="grid grid-cols-2 gap-4">
            <div className="rounded-lg border border-border bg-card/60 px-4 py-3">
              <div className="text-xs text-muted-foreground">Fields mapped</div>
              <div className="mt-0.5 text-xl font-semibold tabular-nums text-foreground">
                {fieldsMapped}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-card/60 px-4 py-3">
              <div className="text-xs text-muted-foreground">
                Unmapped
              </div>
              <div className="mt-0.5 flex items-baseline gap-2">
                <span className="text-xl font-semibold tabular-nums text-foreground">
                  {fieldsUnmapped}
                </span>
                {fieldsUnmapped > 0 && (
                  <Link
                    href="/settings/data-model/mappings"
                    className="text-xs font-medium text-violet-600 hover:underline"
                  >
                    Map now
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        // Spacer so the footer pins to the bottom and the card height matches
        // the sibling InvoiceValueCard in the row (parent grid uses items-stretch).
        <div className="flex-1" aria-hidden="true" />
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-border px-6 py-4">
        <Link
          href="/settings/data-model"
          prefetch
          className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:border-foreground/30 transition-colors cursor-pointer"
        >
          <Pencil className="size-3" strokeWidth={2.75} aria-hidden="true" />
          Edit template
        </Link>
        <button
          type="button"
          onClick={() => setImportOpen(true)}
          className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:border-foreground/30 transition-colors cursor-pointer"
        >
          <Upload className="size-3" strokeWidth={2.75} aria-hidden="true" />
          {hasTemplate ? "Re-upload" : "Upload template"}
        </button>
        {hasTemplate && (
          <Link
            href="/settings/data-model"
            prefetch
            className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            View mappings
            <ArrowRight className="size-3" strokeWidth={2.75} aria-hidden="true" />
          </Link>
        )}
      </div>

      <TemplateImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onSuccess={() => router.refresh()}
      />
    </section>
  );
}
