"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { updateOrgSettings } from "@/lib/api/api-client";
import {
  SettingsCard,
  SettingsCardContent,
  SettingsCardDescription,
  SettingsCardFooter,
  SettingsCardHeader,
  SettingsCardTitle,
} from "./settings-card";

type ExportFormat = "xlsx" | "csv";

export function ExportFormatCard({
  initialFormat,
  existingSettings,
}: {
  initialFormat: ExportFormat;
  existingSettings: Record<string, unknown>;
}) {
  const [format, setFormat] = useState<ExportFormat>(initialFormat);
  const [isPending, startTransition] = useTransition();

  const handleSave = () => {
    startTransition(async () => {
      try {
        await updateOrgSettings({
          settings: { ...existingSettings, default_export_format: format },
        });
        toast.success("Export format updated.");
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to update export format.",
        );
      }
    });
  };

  return (
    <SettingsCard>
      <SettingsCardHeader>
        <SettingsCardTitle>Default export format</SettingsCardTitle>
        <SettingsCardDescription>
          Format used when exporting invoices. Additional formats coming soon.
        </SettingsCardDescription>
      </SettingsCardHeader>

      <SettingsCardContent>
        <Select
          value={format}
          onValueChange={(value) => setFormat(value as ExportFormat)}
        >
          <SelectTrigger className="max-w-[300px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="xlsx">Excel (.xlsx)</SelectItem>
            <SelectItem value="csv" disabled>CSV (.csv) — coming soon</SelectItem>
          </SelectContent>
        </Select>
      </SettingsCardContent>

      <SettingsCardFooter>
        <span>Applies to all future exports.</span>
        <Button
          onClick={handleSave}
          disabled={isPending || format === initialFormat}
          className="h-8 bg-[var(--primary)] text-white hover:bg-[var(--primary)]/90"
        >
          {isPending && <Loader2 className="size-4 animate-spin" />}
          Save
        </Button>
      </SettingsCardFooter>
    </SettingsCard>
  );
}
