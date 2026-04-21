"use client";

import { SectionReveal } from "@/components/ui/section-reveal";
import { EmailAccountsClient } from "./email-accounts-client";
import { InboxBlocklistSettings } from "@/components/inbox/inbox-blocklist-settings";
import {
  SettingsCard,
  SettingsCardContent,
} from "@/components/settings/settings-card";

export default function EmailAccountsPage() {
  return (
    <div className="space-y-6">
      <SectionReveal>
        <EmailAccountsClient role="admin" />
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
