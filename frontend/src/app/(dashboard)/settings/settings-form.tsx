"use client";

import { useCallback, useState, useTransition } from "react";
import { Save, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { GlassCard } from "@/components/ui/glass-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { updateOrgSettings } from "@/lib/api-client";
import type { Organization } from "@/types/database";

// ---------------------------------------------------------------------------
// Types for the settings form fields derived from Organization.settings JSONB
// ---------------------------------------------------------------------------

type OrgSettings = {
  default_export_format: "xlsx" | "csv";
  auto_approve_threshold: number;
  email_notifications: {
    on_upload: boolean;
    on_approval: boolean;
    on_export: boolean;
    on_failure: boolean;
  };
};

const DEFAULT_SETTINGS: OrgSettings = {
  default_export_format: "xlsx",
  auto_approve_threshold: 95,
  email_notifications: {
    on_upload: true,
    on_approval: true,
    on_export: false,
    on_failure: true,
  },
};

function parseSettings(raw: Record<string, unknown>): OrgSettings {
  const s = raw as Partial<OrgSettings>;
  const emailNotif = (s.email_notifications ?? {}) as Partial<
    OrgSettings["email_notifications"]
  >;
  return {
    default_export_format:
      s.default_export_format === "csv" ? "csv" : "xlsx",
    auto_approve_threshold:
      typeof s.auto_approve_threshold === "number"
        ? s.auto_approve_threshold
        : DEFAULT_SETTINGS.auto_approve_threshold,
    email_notifications: {
      on_upload: emailNotif.on_upload ?? DEFAULT_SETTINGS.email_notifications.on_upload,
      on_approval: emailNotif.on_approval ?? DEFAULT_SETTINGS.email_notifications.on_approval,
      on_export: emailNotif.on_export ?? DEFAULT_SETTINGS.email_notifications.on_export,
      on_failure: emailNotif.on_failure ?? DEFAULT_SETTINGS.email_notifications.on_failure,
    },
  };
}

// ---------------------------------------------------------------------------
// Reusable field wrapper
// ---------------------------------------------------------------------------

function Field({
  label,
  htmlFor,
  description,
  children,
}: {
  label: string;
  htmlFor?: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div data-slot="field" className="flex flex-col gap-1.5">
      <Label
        htmlFor={htmlFor ?? label}
        className="text-sm font-medium text-[var(--text-primary)]"
      >
        {label}
      </Label>
      {description && (
        <p className="text-xs text-[var(--text-secondary)]">{description}</p>
      )}
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Notification toggle row
// ---------------------------------------------------------------------------

function NotificationToggle({
  label,
  description,
  checked,
  onCheckedChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onCheckedChange: (val: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between py-2">
      <div className="space-y-0.5">
        <span className="text-sm font-medium text-[var(--text-primary)]">
          {label}
        </span>
        <p className="text-xs text-[var(--text-secondary)]">{description}</p>
      </div>
      <Switch
        checked={checked}
        onCheckedChange={onCheckedChange}
        aria-label={label}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main form
// ---------------------------------------------------------------------------

interface SettingsFormProps {
  org: Organization | null;
}

export function SettingsForm({ org }: SettingsFormProps) {
  const [isPending, startTransition] = useTransition();

  // Form state
  const [name, setName] = useState(org?.name ?? "");
  const settings = parseSettings(org?.settings ?? {});
  const [exportFormat, setExportFormat] = useState<"xlsx" | "csv">(
    settings.default_export_format
  );
  const [threshold, setThreshold] = useState(
    String(settings.auto_approve_threshold)
  );
  const [notifications, setNotifications] = useState(
    settings.email_notifications
  );

  const toggleNotification = useCallback(
    (key: keyof OrgSettings["email_notifications"]) => {
      setNotifications((prev) => ({ ...prev, [key]: !prev[key] }));
    },
    []
  );

  function handleSave() {
    const thresholdNum = Number(threshold);
    if (isNaN(thresholdNum) || thresholdNum < 0 || thresholdNum > 100) {
      toast.error("Auto-approve threshold must be between 0 and 100");
      return;
    }

    startTransition(async () => {
      try {
        await updateOrgSettings({
          name: name.trim() || undefined,
          settings: {
            ...(org?.settings ?? {}),
            default_export_format: exportFormat,
            auto_approve_threshold: thresholdNum,
            email_notifications: notifications,
          },
        });
        toast.success("Settings saved successfully");
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Failed to save settings";
        toast.error(message);
      }
    });
  }

  return (
    <div className="space-y-8">
      {/* Organization Information */}
      <GlassCard className="p-[25px]">
        <h2 className="text-lg font-semibold text-[var(--text-primary)] tracking-tight mb-4">
          Organization Information
        </h2>
        <div className="space-y-4">
          <Field label="Organization Name" htmlFor="org-name">
            <Input
              id="org-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Enter your organization name"
              className="h-9 rounded-[var(--radius-sm)] border-[var(--border-input)] bg-white px-3 text-sm"
            />
          </Field>
        </div>
      </GlassCard>

      {/* Export & Processing */}
      <GlassCard className="p-[25px]">
        <h2 className="text-lg font-semibold text-[var(--text-primary)] tracking-tight mb-4">
          Export &amp; Processing
        </h2>
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field
              label="Default Export Format"
              htmlFor="export-format"
              description="Format used when exporting approved invoices"
            >
              <select
                id="export-format"
                value={exportFormat}
                onChange={(e) =>
                  setExportFormat(e.target.value as "xlsx" | "csv")
                }
                className="h-9 rounded-[var(--radius-sm)] border border-[var(--border-input)] bg-white px-3 text-sm text-[var(--text-primary)] outline-none focus:ring-2 focus:ring-[var(--primary)]/20 focus:border-[var(--primary)]"
              >
                <option value="xlsx">Excel (.xlsx)</option>
                <option value="csv">CSV (.csv)</option>
              </select>
            </Field>
            <Field
              label="Auto-Approve Threshold (%)"
              htmlFor="auto-approve"
              description="Invoices with confidence above this threshold are auto-approved"
            >
              <Input
                id="auto-approve"
                type="number"
                min={0}
                max={100}
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                placeholder="95"
                className="h-9 rounded-[var(--radius-sm)] border-[var(--border-input)] bg-white px-3 text-sm"
              />
            </Field>
          </div>
        </div>
      </GlassCard>

      {/* Email Notifications */}
      <GlassCard className="p-[25px]">
        <h2 className="text-lg font-semibold text-[var(--text-primary)] tracking-tight mb-4">
          Email Notifications
        </h2>
        <p className="text-sm text-[var(--text-secondary)] mb-4">
          Choose when you want to receive email notifications
        </p>
        <div className="divide-y divide-[var(--border-input)]">
          <NotificationToggle
            label="Invoice Uploaded"
            description="Get notified when a new invoice is uploaded or received"
            checked={notifications.on_upload}
            onCheckedChange={() => toggleNotification("on_upload")}
          />
          <NotificationToggle
            label="Invoice Approved"
            description="Get notified when an invoice is approved"
            checked={notifications.on_approval}
            onCheckedChange={() => toggleNotification("on_approval")}
          />
          <NotificationToggle
            label="Invoice Exported"
            description="Get notified when an invoice is exported to Excel"
            checked={notifications.on_export}
            onCheckedChange={() => toggleNotification("on_export")}
          />
          <NotificationToggle
            label="Processing Failed"
            description="Get notified when invoice processing fails"
            checked={notifications.on_failure}
            onCheckedChange={() => toggleNotification("on_failure")}
          />
        </div>
      </GlassCard>

      {/* Save button */}
      <div className="flex justify-end">
        <Button
          onClick={handleSave}
          disabled={isPending}
          className="h-10 px-4 rounded-[var(--radius-sm)] bg-[var(--primary)] text-white font-medium text-sm cursor-pointer hover:bg-[var(--primary)]/90"
        >
          {isPending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Save className="size-4" />
          )}
          {isPending ? "Saving..." : "Save Changes"}
        </Button>
      </div>
    </div>
  );
}
