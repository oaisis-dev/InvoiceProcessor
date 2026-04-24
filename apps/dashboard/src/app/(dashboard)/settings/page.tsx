import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AutoApproveThresholdCard } from "@/components/settings/auto-approve-threshold-card";
import { ExportFormatCard } from "@/components/settings/export-format-card";
import { ExportRoutingCard } from "@/components/settings/export-routing-card";
import { FormatPreferencesCard } from "@/components/settings/format-preferences-card";
import { OrgNameCard } from "@/components/settings/org-name-card";
import {
  getCurrentUserRole,
  getOrgSettingsBundle,
} from "@/lib/queries/settings";
import { parseOrgSettings } from "@/lib/settings/export-routing";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOrgFormatSettings } from "@/lib/settings/format-settings";
import { requireAuthContext } from "@/lib/auth/authz";

async function SettingsContent() {
  const [role, { organization, locations }] = await Promise.all([
    getCurrentUserRole(),
    getOrgSettingsBundle(),
  ]);

  if (role !== "admin") {
    redirect("/settings/data-model");
  }

  const rawSettings = (organization?.settings ?? {}) as Record<string, unknown>;
  const parsed = parseOrgSettings(rawSettings);

  // Phase 10 — pull the current display/export format preferences so the
  // card renders with the selected values instead of a flash of defaults.
  const authResult = await requireAuthContext();
  const formatSettings = authResult.context
    ? await getOrgFormatSettings(
        createAdminClient(),
        authResult.context.orgId,
      )
    : undefined;

  return (
    <div className="space-y-6">
      <OrgNameCard initialName={organization?.name ?? ""} />
      <ExportFormatCard
        initialFormat={parsed.default_export_format}
        existingSettings={rawSettings}
      />
      {formatSettings && <FormatPreferencesCard initial={formatSettings} />}
      <AutoApproveThresholdCard
        initialThreshold={parsed.auto_approve_threshold}
        existingSettings={rawSettings}
      />
      <ExportRoutingCard
        initialMode={parsed.export_routing.mode}
        initialOrgDestination={parsed.export_routing.org_default_destination}
        initialLocationOverrides={parsed.export_routing.location_overrides}
        locations={locations}
        existingSettings={rawSettings}
      />
    </div>
  );
}

export default function GeneralSettingsPage() {
  return (
    <Suspense fallback={null}>
      <SettingsContent />
    </Suspense>
  );
}
