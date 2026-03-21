"use client";

import { useCallback, useEffect, useState } from "react";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { GlassCard } from "@/components/ui/glass-card";
import {
  getNotificationPreferences,
  updateNotificationPreference,
} from "@/lib/api-client";
import type {
  NotificationCategory,
  NotificationPreference,
  NotificationSeverity,
} from "@/types/notifications";
import { toast } from "sonner";

const CATEGORIES: {
  value: NotificationCategory;
  label: string;
  description: string;
}[] = [
  {
    value: "invoice",
    label: "Invoices",
    description: "Processing results, approvals, and exports",
  },
  {
    value: "member",
    label: "Members",
    description: "Invitations, role changes, and deactivations",
  },
  {
    value: "email",
    label: "Email Intake",
    description: "Inbox health alerts and connection issues",
  },
  {
    value: "system",
    label: "System",
    description: "Configuration changes and system updates",
  },
];

const SEVERITY_OPTIONS: { value: NotificationSeverity; label: string }[] = [
  { value: "info", label: "All (info+)" },
  { value: "warning", label: "Warning+" },
  { value: "critical", label: "Critical only" },
];

type PreferenceMap = Record<NotificationCategory, NotificationPreference>;

function defaultPreference(category: NotificationCategory): NotificationPreference {
  return {
    id: "",
    user_id: "",
    org_id: "",
    category,
    in_app_enabled: true,
    email_enabled: true,
    minimum_severity: "info",
    created_at: "",
    updated_at: "",
  };
}

export function NotificationPreferencesForm() {
  const [preferences, setPreferences] = useState<PreferenceMap | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const result = await getNotificationPreferences();
        const map: PreferenceMap = {} as PreferenceMap;
        for (const cat of CATEGORIES) {
          const existing = result.data.find((p) => p.category === cat.value);
          map[cat.value] = existing ?? defaultPreference(cat.value);
        }
        setPreferences(map);
      } catch {
        toast.error("Failed to load notification preferences");
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, []);

  const handleToggle = useCallback(
    async (
      category: NotificationCategory,
      field: "in_app_enabled" | "email_enabled",
      value: boolean
    ) => {
      if (!preferences) return;
      const pref = preferences[category];
      const updated = { ...pref, [field]: value };

      setPreferences((prev) => (prev ? { ...prev, [category]: updated } : prev));

      try {
        await updateNotificationPreference({
          category: updated.category,
          in_app_enabled: updated.in_app_enabled,
          email_enabled: updated.email_enabled,
          minimum_severity: updated.minimum_severity,
        });
      } catch {
        // Revert on error
        setPreferences((prev) => (prev ? { ...prev, [category]: pref } : prev));
        toast.error("Failed to update preference");
      }
    },
    [preferences]
  );

  const handleSeverity = useCallback(
    async (category: NotificationCategory, severity: NotificationSeverity) => {
      if (!preferences) return;
      const pref = preferences[category];
      const updated = { ...pref, minimum_severity: severity };

      setPreferences((prev) => (prev ? { ...prev, [category]: updated } : prev));

      try {
        await updateNotificationPreference({
          category: updated.category,
          in_app_enabled: updated.in_app_enabled,
          email_enabled: updated.email_enabled,
          minimum_severity: updated.minimum_severity,
        });
      } catch {
        setPreferences((prev) => (prev ? { ...prev, [category]: pref } : prev));
        toast.error("Failed to update preference");
      }
    },
    [preferences]
  );

  if (isLoading) {
    return (
      <div className="space-y-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <GlassCard key={i} className="h-24 animate-pulse" />
        ))}
      </div>
    );
  }

  if (!preferences) return null;

  return (
    <div className="space-y-4">
      {CATEGORIES.map((cat) => {
        const pref = preferences[cat.value];
        return (
          <GlassCard key={cat.value} className="p-5">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  {cat.label}
                </p>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  {cat.description}
                </p>
              </div>
              <div className="flex items-center gap-4">
                <Select
                  value={pref.minimum_severity}
                  onValueChange={(v) =>
                    handleSeverity(cat.value, v as NotificationSeverity)
                  }
                >
                  <SelectTrigger className="h-8 w-[130px] text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SEVERITY_OPTIONS.map((opt) => (
                      <SelectItem
                        key={opt.value}
                        value={opt.value}
                        className="text-xs"
                      >
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="mt-4 flex items-center gap-6">
              <div className="flex items-center gap-2">
                <Switch
                  id={`${cat.value}-in-app`}
                  checked={pref.in_app_enabled}
                  onCheckedChange={(v) =>
                    handleToggle(cat.value, "in_app_enabled", v)
                  }
                />
                <Label
                  htmlFor={`${cat.value}-in-app`}
                  className="text-xs text-[var(--text-secondary)]"
                >
                  In-app
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  id={`${cat.value}-email`}
                  checked={pref.email_enabled}
                  onCheckedChange={(v) =>
                    handleToggle(cat.value, "email_enabled", v)
                  }
                />
                <Label
                  htmlFor={`${cat.value}-email`}
                  className="text-xs text-[var(--text-secondary)]"
                >
                  Email
                </Label>
              </div>
            </div>
          </GlassCard>
        );
      })}
    </div>
  );
}
