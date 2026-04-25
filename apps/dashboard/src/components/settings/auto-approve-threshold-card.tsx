"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { updateOrgSettings } from "@/lib/api/api-client";
import {
  SettingsCard,
  SettingsCardContent,
  SettingsCardDescription,
  SettingsCardFooter,
  SettingsCardHeader,
  SettingsCardTitle,
} from "./settings-card";

export function AutoApproveThresholdCard({
  initialThreshold,
  existingSettings,
}: {
  initialThreshold: number;
  existingSettings: Record<string, unknown>;
}) {
  const [threshold, setThreshold] = useState(String(initialThreshold));
  const [isPending, startTransition] = useTransition();

  const handleSave = () => {
    const parsed = Number(threshold);
    if (Number.isNaN(parsed) || parsed < 0 || parsed > 100) {
      toast.error("Threshold must be between 0 and 100.");
      return;
    }
    startTransition(async () => {
      try {
        await updateOrgSettings({
          settings: { ...existingSettings, auto_approve_threshold: parsed },
        });
        toast.success("Auto-approve threshold updated.");
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to update threshold.",
        );
      }
    });
  };

  return (
    <SettingsCard>
      <SettingsCardHeader>
        <SettingsCardTitle>Auto-approve threshold</SettingsCardTitle>
        <SettingsCardDescription>
          Invoices with extraction quality at or above this percentage are
          marked as &ldquo;Processed&rdquo; and don&rsquo;t need manual review.
        </SettingsCardDescription>
      </SettingsCardHeader>

      <SettingsCardContent>
        <div className="flex items-center gap-2">
          <Input
            type="number"
            min={0}
            max={100}
            inputMode="numeric"
            value={threshold}
            onChange={(event) => setThreshold(event.target.value)}
            className="max-w-[120px]"
          />
          <span className="text-sm text-[var(--text-secondary)]">%</span>
        </div>
      </SettingsCardContent>

      <SettingsCardFooter>
        <span>Enter a value between 0 and 100.</span>
        <Button
          onClick={handleSave}
          disabled={isPending || threshold === String(initialThreshold)}
          className="h-8 bg-[var(--primary)] text-white hover:bg-[var(--primary)]/90"
        >
          {isPending && <Loader2 className="size-4 animate-spin" />}
          Save
        </Button>
      </SettingsCardFooter>
    </SettingsCard>
  );
}
