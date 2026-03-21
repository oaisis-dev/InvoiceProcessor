"use client";

import { SectionReveal } from "@/components/ui/section-reveal";
import { NotificationPreferencesForm } from "@/components/notification-preferences-form";

export default function NotificationsSettingsPage() {
  return (
    <SectionReveal>
      <div className="space-y-6">
        <div>
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">
            Notification Preferences
          </h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Choose which notifications you receive and how they are delivered.
          </p>
        </div>
        <NotificationPreferencesForm />
      </div>
    </SectionReveal>
  );
}
