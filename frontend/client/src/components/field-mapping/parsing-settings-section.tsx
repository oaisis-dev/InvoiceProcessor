"use client";

import { useState } from "react";
import { AlertTriangle, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import {
  resolveEffectiveSettings,
  SETTING_KEYS,
  type NormalizationSetting,
  type SettingTier,
} from "@/lib/field-mapping-utils";

const TIER_BADGE: Record<SettingTier, { label: string; className: string }> = {
  sys: { label: "system", className: "bg-blue-50 text-blue-600" },
  org: { label: "org", className: "bg-emerald-50 text-emerald-600" },
  det: { label: "detected", className: "bg-amber-50 text-amber-600" },
  vndr: { label: "vendor", className: "bg-purple-50 text-purple-600" },
};

const SETTING_LABELS: Record<string, string> = {
  currency_code: "Currency",
  date_input_format: "Date Format",
  date_display_format: "Display Format",
  decimal_separator: "Decimal Sep",
  thousands_separator: "Thousands Sep",
};

type ParseFailureRec = {
  id: string;
  raw_label: string;
  suggested_field_key: string | null;
  vendor_name: string | null;
};

type FormatOptionItem = {
  option_value: string;
  display_label: string;
  is_default: boolean;
};

interface ParsingSettingsSectionProps {
  vendorName: string | null;
  allSettings: NormalizationSetting[];
  systemDefaults: Record<string, string>;
  detectedSettings: Record<string, string> | null;
  formatOptions: Record<string, FormatOptionItem[]>;
  parseFailures: ParseFailureRec[];
  onSettingCreated: () => void;
}

export function ParsingSettingsSection({
  vendorName,
  allSettings,
  systemDefaults,
  detectedSettings,
  formatOptions,
  parseFailures,
  onSettingCreated,
}: ParsingSettingsSectionProps) {
  const effectiveSettings = resolveEffectiveSettings(
    allSettings,
    vendorName,
    systemDefaults,
    detectedSettings,
  );
  const [showAddForm, setShowAddForm] = useState(false);
  const [addKey, setAddKey] = useState("");
  const [addValue, setAddValue] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleAddOverride() {
    if (!addKey || !addValue.trim()) {
      toast.error("Select a setting and enter a value.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/settings/data-model/normalization-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          setting_key: addKey,
          value: addValue.trim(),
          vendor_name_pattern: vendorName,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        toast.error(data?.detail ?? "Failed to create setting.");
        return;
      }
      toast.success(`Vendor override created: ${SETTING_LABELS[addKey] ?? addKey} = ${addValue.trim()}`);
      setShowAddForm(false);
      setAddKey("");
      setAddValue("");
      onSettingCreated();
    } catch {
      toast.error("Request failed.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApplyFix(settingKey: string, value: string) {
    setSubmitting(true);
    try {
      const res = await fetch("/api/settings/data-model/normalization-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          setting_key: settingKey,
          value,
          vendor_name_pattern: vendorName,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        toast.error(data?.detail ?? "Failed to apply fix.");
        return;
      }
      toast.success(`Applied: ${SETTING_LABELS[settingKey] ?? settingKey} = ${value} for ${vendorName ?? "org"}`);
      onSettingCreated();
    } catch {
      toast.error("Request failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="border-b border-border">
      <div className="px-3 py-2">
        <div className="flex items-center justify-between mb-2">
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Parsing Settings
            </h4>
            {vendorName && (
              <p className="text-[10px] text-muted-foreground">Vendor: {vendorName}</p>
            )}
          </div>
          {vendorName && (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-[10px]"
              onClick={() => setShowAddForm(!showAddForm)}
            >
              <Plus className="size-3 mr-0.5" />
              Vendor override
            </Button>
          )}
        </div>

        {/* Settings table */}
        <div className="space-y-1">
          {effectiveSettings.map(({ key, value, tier }) => {
            const badge = TIER_BADGE[tier];
            return (
              <div key={key} className="flex items-center gap-2 text-xs">
                <span className="w-24 text-muted-foreground truncate">
                  {SETTING_LABELS[key] ?? key}
                </span>
                <span className="font-mono font-medium">{value}</span>
                <span
                  className={`ml-auto rounded px-1.5 py-0.5 text-[9px] font-medium ${badge.className}`}
                >
                  {badge.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Add vendor override form */}
        {showAddForm && (
          <div className="mt-2 rounded-md border border-border bg-muted/20 p-2 space-y-2">
            <div className="flex gap-2">
              <div className="flex-1 space-y-1">
                <Label className="text-[10px]">Setting</Label>
                <Select value={addKey} onValueChange={setAddKey}>
                  <SelectTrigger className="h-7 text-xs">
                    <SelectValue placeholder="Select..." />
                  </SelectTrigger>
                  <SelectContent>
                    {SETTING_KEYS.map((k) => (
                      <SelectItem key={k} value={k} className="text-xs">
                        {SETTING_LABELS[k] ?? k}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex-1 space-y-1">
                <Label className="text-[10px]">Value</Label>
                {(() => {
                  const opts = formatOptions[addKey] ?? [];
                  if (opts.length > 0) {
                    return (
                      <Select value={addValue} onValueChange={setAddValue}>
                        <SelectTrigger className="h-7 text-xs">
                          <SelectValue placeholder="Select..." />
                        </SelectTrigger>
                        <SelectContent>
                          {opts.map((o) => (
                            <SelectItem key={o.option_value} value={o.option_value} className="text-xs">
                              {o.display_label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    );
                  }
                  return (
                    <Input
                      className="h-7 text-xs"
                      placeholder="e.g. DD.MM.YYYY"
                      value={addValue}
                      onChange={(e) => setAddValue(e.target.value)}
                    />
                  );
                })()}
              </div>
            </div>
            <div className="flex justify-end gap-1">
              <Button variant="outline" size="sm" className="h-6 text-[10px]" onClick={() => setShowAddForm(false)}>
                Cancel
              </Button>
              <Button size="sm" className="h-6 text-[10px]" onClick={handleAddOverride} disabled={submitting}>
                Create
              </Button>
            </div>
          </div>
        )}

        {/* Parse failure alerts */}
        {parseFailures.length > 0 && (
          <div className="mt-2 space-y-1">
            {parseFailures.map((pf) => {
              const suggestedFormat = pf.suggested_field_key;
              return (
                <div
                  key={pf.id}
                  className="flex items-start gap-1.5 rounded bg-amber-50 px-2 py-1.5 text-[10px] text-amber-800"
                >
                  <AlertTriangle className="size-3 mt-0.5 shrink-0" />
                  <div className="flex-1">
                    <span className="font-mono">{pf.raw_label}</span>
                    {suggestedFormat && (
                      <span> — try <span className="font-mono font-medium">{suggestedFormat}</span>?</span>
                    )}
                  </div>
                  {suggestedFormat && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-5 px-1.5 text-[9px] shrink-0"
                      onClick={() => handleApplyFix("date_input_format", suggestedFormat)}
                      disabled={submitting}
                    >
                      Apply
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
