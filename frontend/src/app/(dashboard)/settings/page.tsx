import { redirect } from "next/navigation";
import {
  getCurrentUserRole,
  getOrgSettingsBundle,
} from "@/lib/queries/settings";
import { SettingsForm } from "./settings-form";
import { SectionReveal } from "@/components/ui/section-reveal";

export default async function GeneralSettingsPage() {
  const role = await getCurrentUserRole();
  if (role !== "admin") {
    redirect("/settings/vendor-rules");
  }

  const { organization, locations } = await getOrgSettingsBundle();

  return (
    <div className="space-y-8">
      {/* Page header */}
      <SectionReveal>
        <h1 className="text-2xl font-semibold text-[var(--text-primary)] tracking-[0.07px]">
          Settings
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1 text-pretty">
          Configure your invoice processing preferences
        </p>
      </SectionReveal>

      <SectionReveal delay={0.03}>
        <SettingsForm org={organization} locations={locations} />
      </SectionReveal>
    </div>
  );
}
