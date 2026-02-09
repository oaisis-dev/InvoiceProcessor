import { getOrgSettings } from "@/lib/queries/settings";
import { SettingsForm } from "./settings-form";

export default async function GeneralSettingsPage() {
  const org = await getOrgSettings();

  return (
    <div className="space-y-8">
      {/* Page header */}
      <div>
        <h1 className="text-2xl font-semibold text-[var(--text-primary)] tracking-[0.07px]">
          Settings
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1">
          Configure your invoice processing preferences
        </p>
      </div>

      <SettingsForm org={org} />
    </div>
  );
}
