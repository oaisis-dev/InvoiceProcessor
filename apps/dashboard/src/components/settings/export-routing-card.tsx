"use client";

import { useCallback, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { updateOrgSettings } from "@/lib/api/api-client";
import type { SettingsLocation } from "@/lib/queries/settings";
import {
  SettingsCard,
  SettingsCardContent,
  SettingsCardDescription,
  SettingsCardFooter,
  SettingsCardHeader,
  SettingsCardTitle,
} from "./settings-card";

type RoutingMode = "org_wide" | "per_location";

export function ExportRoutingCard({
  initialMode,
  initialOrgDestination,
  initialLocationOverrides,
  locations,
  existingSettings,
}: {
  initialMode: RoutingMode;
  initialOrgDestination: string;
  initialLocationOverrides: Record<string, string>;
  locations: SettingsLocation[];
  existingSettings: Record<string, unknown>;
}) {
  const [mode, setMode] = useState<RoutingMode>(initialMode);
  const [orgDestination, setOrgDestination] = useState(initialOrgDestination);
  const [overrides, setOverrides] = useState<Record<string, string>>(
    initialLocationOverrides,
  );
  const [isPending, startTransition] = useTransition();

  const activeLocations = locations.filter((location) => location.is_active);

  const updateOverride = useCallback((locationId: string, value: string) => {
    setOverrides((prev) => ({ ...prev, [locationId]: value }));
  }, []);

  const handleSave = () => {
    if (!orgDestination.trim()) {
      toast.error("Organization default destination is required.");
      return;
    }
    startTransition(async () => {
      const sanitized = Object.entries(overrides).reduce<Record<string, string>>(
        (acc, [locationId, dest]) => {
          const trimmed = dest.trim();
          if (trimmed) acc[locationId] = trimmed;
          return acc;
        },
        {},
      );
      try {
        await updateOrgSettings({
          settings: {
            ...existingSettings,
            export_routing: {
              mode,
              org_default_destination: orgDestination.trim(),
              location_overrides: sanitized,
            },
          },
        });
        toast.success("Export routing updated.");
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to update routing.",
        );
      }
    });
  };

  return (
    <SettingsCard>
      <SettingsCardHeader>
        <SettingsCardTitle>Export routing</SettingsCardTitle>
        <SettingsCardDescription>
          Choose where approved invoices are exported. Use an organization-wide
          destination, or override per location.
        </SettingsCardDescription>
      </SettingsCardHeader>

      <SettingsCardContent className="space-y-4">
        <div className="flex flex-col gap-1.5">
          <Label className="text-sm">Routing mode</Label>
          <Select
            value={mode}
            onValueChange={(value) => setMode(value as RoutingMode)}
          >
            <SelectTrigger className="max-w-[300px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="org_wide">Organization-wide default</SelectItem>
              <SelectItem value="per_location">
                Per-location with fallback
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label className="text-sm">Organization default destination</Label>
          <Input
            value={orgDestination}
            onChange={(event) => setOrgDestination(event.target.value)}
            placeholder="e.g., gsheets://finance/main"
            inputMode="url"
            className="max-w-[400px]"
          />
        </div>

        {mode === "per_location" && (
          <div className="space-y-3">
            <Label className="text-sm">Per-location overrides</Label>
            {activeLocations.length === 0 ? (
              <p className="text-sm text-[var(--text-secondary)]">
                No active locations. Exports will use the organization default.
              </p>
            ) : (
              activeLocations.map((location) => (
                <div key={location.id} className="flex flex-col gap-1.5">
                  <Label
                    htmlFor={`routing-${location.id}`}
                    className="text-xs text-[var(--text-secondary)]"
                  >
                    {location.name}
                  </Label>
                  <Input
                    id={`routing-${location.id}`}
                    value={overrides[location.id] ?? ""}
                    onChange={(event) =>
                      updateOverride(location.id, event.target.value)
                    }
                    placeholder="Leave blank to use org default"
                    inputMode="url"
                    className="max-w-[400px]"
                  />
                </div>
              ))
            )}
          </div>
        )}
      </SettingsCardContent>

      <SettingsCardFooter>
        <span>Destinations accept gsheets://, s3://, or https:// URIs.</span>
        <Button
          onClick={handleSave}
          disabled={isPending}
          className="h-8 bg-[var(--primary)] text-white hover:bg-[var(--primary)]/90"
        >
          {isPending && <Loader2 className="size-4 animate-spin" />}
          Save
        </Button>
      </SettingsCardFooter>
    </SettingsCard>
  );
}
