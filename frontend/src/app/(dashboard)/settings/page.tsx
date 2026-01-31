"use client";

import { Save } from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div data-slot="field" className="flex flex-col gap-1.5">
      <Label
        htmlFor={label}
        className="text-sm font-medium text-[var(--text-primary)]"
      >
        {label}
      </Label>
      {children}
    </div>
  );
}

export default function GeneralSettingsPage() {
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

      {/* Business Information */}
      <GlassCard className="p-[25px]">
        <h2 className="text-lg font-semibold text-[var(--text-primary)] tracking-tight mb-4">
          Business Information
        </h2>
        <div className="space-y-4">
          <Field label="Business Name">
            <Input
              id="Business Name"
              defaultValue="My Restaurant Group"
              className="h-9 rounded-[var(--radius-sm)] border-[var(--border-input)] bg-white px-3 text-sm"
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Default Tax Rate (%)">
              <Input
                id="Default Tax Rate (%)"
                defaultValue="8.0"
                className="h-9 rounded-[var(--radius-sm)] border-[var(--border-input)] bg-white px-3 text-sm"
              />
            </Field>
            <Field label="Currency">
              <Input
                id="Currency"
                defaultValue="USD"
                className="h-9 rounded-[var(--radius-sm)] border-[var(--border-input)] bg-white px-3 text-sm"
              />
            </Field>
          </div>
        </div>
      </GlassCard>

      {/* Multi-Location Configuration */}
      <GlassCard className="p-[25px]">
        <h2 className="text-lg font-semibold text-[var(--text-primary)] tracking-tight mb-4">
          Multi-Location Configuration
        </h2>
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <span className="text-sm font-medium text-[var(--text-primary)]">
                Enable Multi-Location Support
              </span>
              <p className="text-xs text-[var(--text-secondary)]">
                Track invoices by location
              </p>
            </div>
            <Switch id="multi-location" aria-label="Enable Multi-Location Support" />
          </div>
          <Field label="Default Location">
            <Input
              id="Default Location"
              defaultValue="Main Location"
              className="h-9 rounded-[var(--radius-sm)] border-[var(--border-input)] bg-white px-3 text-sm"
            />
          </Field>
        </div>
      </GlassCard>

      {/* Save button */}
      <div className="flex justify-end">
        <Button
          className="h-10 px-4 rounded-[var(--radius-sm)] bg-[var(--primary)] text-white font-medium text-sm cursor-pointer hover:bg-[var(--primary)]/90"
        >
          <Save className="size-4" />
          Save Changes
        </Button>
      </div>
    </div>
  );
}
