import { redirect } from "next/navigation";
import { SectionReveal } from "@/components/ui/section-reveal";
import { getCurrentUserRole } from "@/lib/queries/settings";
import { EmailAccountsClient } from "./email-accounts-client";
import { InboxBlocklistSettings } from "@/components/inbox/inbox-blocklist-settings";
import {
  SettingsCard,
  SettingsCardContent,
} from "@/components/settings/settings-card";

export default async function EmailAccountsPage() {
  const role = await getCurrentUserRole();
  if (role !== "admin" && role !== "manager") {
    redirect("/invoices");
  }

  return (
    <div className="space-y-6">
      <SectionReveal>
        <EmailAccountsClient role={role} />
      </SectionReveal>

      <SectionReveal>
        <SettingsCard>
          <SettingsCardContent className="pt-6">
            <InboxBlocklistSettings />
          </SettingsCardContent>
        </SettingsCard>
      </SectionReveal>
    </div>
  );
}
