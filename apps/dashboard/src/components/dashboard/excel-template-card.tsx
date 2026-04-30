"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Sheet, Upload, Pencil, ArrowRight } from "lucide-react";
import { TemplateImportDialog } from "@/components/settings/template-import-dialog";
import { Button } from "@/components/ui/button";
import {
  DashboardCard,
  DashboardCardHeader,
  DashboardCardFooter,
} from "@/components/dashboard/dashboard-card";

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
    <DashboardCard aria-labelledby="excel-template-heading">
      <DashboardCardHeader className="items-start py-4">
        <div className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
            <Sheet className="size-4" strokeWidth={2.75} aria-hidden="true" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            <h2
              id="excel-template-heading"
              className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"
            >
              Your Excel template
            </h2>
            {hasTemplate ? (
              <p className="mt-1 truncate font-mono text-sm font-medium text-foreground">
                {filename}
              </p>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">
                No template uploaded yet. Upload your chart of accounts to
                define the output structure.
              </p>
            )}
          </div>
        </div>
      </DashboardCardHeader>

      {hasTemplate ? (
        <div className="flex-1 px-5 py-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg border border-border bg-card px-4 py-3 shadow-sm">
              <div className="text-[11px] text-muted-foreground">Fields mapped</div>
              <div className="mt-1.5 text-2xl font-semibold tabular-nums leading-none text-foreground">
                {fieldsMapped}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-card px-4 py-3 shadow-sm">
              <div className="text-[11px] text-muted-foreground">Unmapped</div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-2xl font-semibold tabular-nums leading-none text-foreground">
                  {fieldsUnmapped}
                </span>
                {fieldsUnmapped > 0 && (
                  <Link
                    href="/settings/data-model/mappings"
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    Map now
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1" aria-hidden="true" />
      )}

      <DashboardCardFooter>
        <Button asChild size="sm" variant="outline">
          <Link href="/settings/data-model" prefetch>
            <Pencil className="size-3" strokeWidth={2.75} aria-hidden="true" />
            Edit template
          </Link>
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setImportOpen(true)}
        >
          <Upload className="size-3" strokeWidth={2.75} aria-hidden="true" />
          {hasTemplate ? "Re-upload" : "Upload template"}
        </Button>
        {hasTemplate && (
          <Link
            href="/settings/data-model"
            prefetch
            className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            View mappings
            <ArrowRight className="size-3" strokeWidth={2.75} aria-hidden="true" />
          </Link>
        )}
      </DashboardCardFooter>

      <TemplateImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onSuccess={() => router.refresh()}
      />
    </DashboardCard>
  );
}
