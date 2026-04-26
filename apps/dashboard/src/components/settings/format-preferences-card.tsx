"use client";

/**
 * Phase 10 — org-wide display/export format preferences card.
 *
 * Three selects covering the values the plan locks in: date display format,
 * decimal separator, thousands separator. USD is the assumed currency until
 * multi-currency lands post-v1 (currently hardcoded in the help text, not a
 * select). Save is atomic — one PUT with all three values.
 */

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  SettingsCard,
  SettingsCardContent,
  SettingsCardDescription,
  SettingsCardFooter,
  SettingsCardHeader,
  SettingsCardTitle,
} from "./settings-card";
import {
  formatCurrencyWith,
  formatDateWith,
  formatNumberWith,
} from "@/lib/format";
import type { OrgFormatSettings } from "@/lib/settings/format-settings";

// Mirrors format_options rows (is_active=true, excluding "auto" — auto-
// detection lands post-v1 when multi-locale is real). Keeping the list
// literal in the UI keeps the card snappy (no extra GET) and the values
// match what the server accepts.
const DATE_FORMAT_OPTIONS = [
  { value: "YYYY-MM-DD", label: "YYYY-MM-DD (ISO)" },
  { value: "MM/DD/YYYY", label: "MM/DD/YYYY" },
  { value: "DD/MM/YYYY", label: "DD/MM/YYYY" },
  { value: "DD.MM.YYYY", label: "DD.MM.YYYY" },
  { value: "MM-DD-YYYY", label: "MM-DD-YYYY" },
  { value: "DD-MM-YYYY", label: "DD-MM-YYYY" },
  { value: "YYYY/MM/DD", label: "YYYY/MM/DD" },
];

const DECIMAL_OPTIONS = [
  { value: ".", label: "Period (.)" },
  { value: ",", label: "Comma (,)" },
];

const THOUSANDS_OPTIONS = [
  { value: ",", label: "Comma (,)" },
  { value: ".", label: "Period (.)" },
  { value: " ", label: "Space" },
  { value: "'", label: "Apostrophe (')" },
  { value: "", label: "None" },
];

export function FormatPreferencesCard({
  initial,
}: {
  initial: OrgFormatSettings;
}) {
  const router = useRouter();
  const [settings, setSettings] = useState<OrgFormatSettings>(initial);
  const [isPending, startTransition] = useTransition();

  const isDirty =
    settings.date_display_format !== initial.date_display_format ||
    settings.decimal_separator !== initial.decimal_separator ||
    settings.thousands_separator !== initial.thousands_separator;

  const handleSave = () => {
    startTransition(async () => {
      try {
        const res = await fetch("/api/settings/format-normalization", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(settings),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => null);
          throw new Error(err?.error ?? `Save failed (${res.status})`);
        }
        toast.success("Format preferences updated");
        // Force a re-render so the OrgFormatProvider seeds with the new
        // values — the provider reads from layout.tsx which is a server
        // component, so `router.refresh()` re-fetches and re-pushes.
        router.refresh();
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to save preferences",
        );
      }
    });
  };

  return (
    <SettingsCard>
      <SettingsCardHeader>
        <SettingsCardTitle>Display &amp; export formatting</SettingsCardTitle>
        <SettingsCardDescription>
          How dates and numbers render across the dashboard and in Excel
          exports. The underlying canonical values stay unchanged — only the
          display changes.
        </SettingsCardDescription>
      </SettingsCardHeader>

      <SettingsCardContent>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label
              htmlFor="format-date"
              className="text-sm text-[var(--text-secondary)]"
            >
              Date format
            </Label>
            <Select
              value={settings.date_display_format}
              onValueChange={(v) =>
                setSettings((p) => ({ ...p, date_display_format: v }))
              }
            >
              <SelectTrigger id="format-date" className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DATE_FORMAT_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label
              htmlFor="format-decimal"
              className="text-sm text-[var(--text-secondary)]"
            >
              Decimal separator
            </Label>
            <Select
              value={settings.decimal_separator}
              onValueChange={(v) =>
                setSettings((p) => ({ ...p, decimal_separator: v }))
              }
            >
              <SelectTrigger id="format-decimal" className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DECIMAL_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label
              htmlFor="format-thousands"
              className="text-sm text-[var(--text-secondary)]"
            >
              Thousands separator
            </Label>
            <Select
              value={settings.thousands_separator}
              onValueChange={(v) =>
                setSettings((p) => ({ ...p, thousands_separator: v }))
              }
            >
              <SelectTrigger id="format-thousands" className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {THOUSANDS_OPTIONS.map((o) => (
                  <SelectItem key={o.value || "none"} value={o.value || " "}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label className="text-sm text-[var(--text-secondary)]">
              Currency
            </Label>
            <div className="flex h-9 items-center rounded border border-[var(--dashboard-hairline)]/60 bg-[var(--dashboard-panel)] px-3 text-sm text-[var(--text-secondary)]">
              USD — multi-currency coming soon
            </div>
          </div>
        </div>

        {/* Live preview — re-renders as the dropdowns change so reviewers see
            exactly how their invoices will appear before they save. */}
        <div
          data-testid="format-preferences-preview"
          className="mt-4 rounded border border-[var(--dashboard-hairline)]/60 bg-[var(--dashboard-panel)]/50 px-4 py-3 text-sm"
        >
          <div className="mb-1 text-xs uppercase tracking-wide text-[var(--text-secondary)]">
            Preview
          </div>
          <dl className="grid grid-cols-3 gap-3 tabular-nums">
            <div>
              <dt className="text-xs text-[var(--text-secondary)]">Date</dt>
              <dd className="font-medium">{formatDateWith("2026-06-15", settings)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--text-secondary)]">Number</dt>
              <dd className="font-medium">{formatNumberWith(1234567.89, settings)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--text-secondary)]">Currency</dt>
              <dd className="font-medium">{formatCurrencyWith(1247.5, settings)}</dd>
            </div>
          </dl>
        </div>
      </SettingsCardContent>

      <SettingsCardFooter>
        <span>Applies to dashboard rendering and all new exports.</span>
        <Button
          onClick={handleSave}
          disabled={isPending || !isDirty}
          className="h-8 bg-[var(--primary)] text-white hover:bg-[var(--primary)]/90"
        >
          {isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
          Save
        </Button>
      </SettingsCardFooter>
    </SettingsCard>
  );
}
