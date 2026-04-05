import { Shield } from "lucide-react";
import {
  SettingsCard,
  SettingsCardContent,
  SettingsCardDescription,
  SettingsCardHeader,
  SettingsCardTitle,
} from "@/components/settings/settings-card";

export const metadata = {
  title: "Security | Settings",
};

export default function SecuritySettingsPage() {
  return (
    <div className="space-y-6">
      <SettingsCard>
        <SettingsCardHeader>
          <div className="flex items-center gap-3">
            <Shield className="size-5 text-[var(--text-secondary)]" />
            <SettingsCardTitle>Security</SettingsCardTitle>
          </div>
          <SettingsCardDescription>
            Two-factor authentication, session management, and audit logs are
            coming soon. Contact support if you need early access.
          </SettingsCardDescription>
        </SettingsCardHeader>
        <SettingsCardContent>
          <p className="text-sm text-[var(--text-secondary)]">
            This page is a placeholder. Security controls will be available in a
            future release.
          </p>
        </SettingsCardContent>
      </SettingsCard>
    </div>
  );
}
