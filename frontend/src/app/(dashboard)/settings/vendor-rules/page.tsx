"use client";

import { useRef, useState } from "react";
import { Plus, Trash2, Save } from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";

interface VendorRule {
  id: string;
  name: string;
  threshold: string;
}

interface Category {
  label: string;
  enabled: boolean;
}

const DEFAULT_VENDORS: VendorRule[] = [
  { id: "1", name: "Sysco Foods", threshold: "10" },
  { id: "2", name: "US Foods", threshold: "15" },
  { id: "3", name: "Restaurant Depot", threshold: "12" },
];

const DEFAULT_CATEGORIES: Category[] = [
  { label: "Food & Beverage", enabled: true },
  { label: "Paper Goods", enabled: true },
  { label: "Cleaning Supplies", enabled: true },
];

function VendorField({
  label,
  id,
  children,
}: {
  label: string;
  id: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col">
      <Label
        htmlFor={id}
        className="text-sm font-medium text-[var(--text-primary)] h-3.5 items-center"
      >
        {label}
      </Label>
      {children}
    </div>
  );
}

export default function VendorRulesPage() {
  const nextId = useRef(4);
  const [vendors, setVendors] = useState<VendorRule[]>(DEFAULT_VENDORS);
  const [categories, setCategories] =
    useState<Category[]>(DEFAULT_CATEGORIES);

  function addVendor() {
    setVendors((prev) => [
      ...prev,
      { id: String(nextId.current++), name: "", threshold: "" },
    ]);
  }

  function removeVendor(id: string) {
    setVendors((prev) => prev.filter((v) => v.id !== id));
  }

  function updateVendor(id: string, field: "name" | "threshold", value: string) {
    setVendors((prev) =>
      prev.map((v) => (v.id === id ? { ...v, [field]: value } : v))
    );
  }

  function toggleCategory(index: number) {
    setCategories((prev) =>
      prev.map((c, i) =>
        i === index ? { ...c, enabled: !c.enabled } : c
      )
    );
  }

  return (
    <div className="space-y-6">
      {/* Vendor Rules & Alerts card */}
      <GlassCard className="p-[25px] space-y-6">
        {/* Header row */}
        <div className="flex items-center justify-between">
          <div className="flex flex-col gap-1">
            <h2 className="text-lg font-semibold text-[var(--text-primary)] tracking-tight">
              Vendor Rules &amp; Alerts
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Set price change thresholds for each vendor
            </p>
          </div>
          <Button
            onClick={addVendor}
            className="h-8 px-3 rounded-[var(--radius-sm)] bg-[var(--primary)] text-white font-medium text-sm cursor-pointer hover:bg-[var(--primary)]/90"
            size="sm"
          >
            <Plus className="size-4" />
            Add Vendor
          </Button>
        </div>

        {/* Vendor rows */}
        <div className="flex flex-col gap-4">
          {vendors.map((vendor) => (
            <div
              key={vendor.id}
              className="flex items-end gap-4 bg-white/50 border border-[var(--border-input)] rounded-[var(--radius-md)] px-[17px] pb-[17px] pt-[17px]"
            >
              <div className="flex-1">
                <VendorField label="Vendor Name" id={`vendor-name-${vendor.id}`}>
                  <Input
                    id={`vendor-name-${vendor.id}`}
                    value={vendor.name}
                    onChange={(e) =>
                      updateVendor(vendor.id, "name", e.target.value)
                    }
                    className="h-9 rounded-[var(--radius-sm)] border-[var(--border-input)] bg-white px-3 text-sm"
                  />
                </VendorField>
              </div>
              <div className="w-48">
                <VendorField
                  label="Price Alert Threshold (%)"
                  id={`vendor-threshold-${vendor.id}`}
                >
                  <Input
                    id={`vendor-threshold-${vendor.id}`}
                    value={vendor.threshold}
                    onChange={(e) =>
                      updateVendor(vendor.id, "threshold", e.target.value)
                    }
                    className="h-9 rounded-[var(--radius-sm)] border-[var(--border-input)] bg-white px-3 text-sm"
                  />
                </VendorField>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => removeVendor(vendor.id)}
                aria-label="Delete vendor"
                className="size-9 shrink-0 text-[var(--error)] hover:text-[var(--error)] hover:bg-[var(--error-10)] cursor-pointer"
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          ))}
        </div>

        {/* Line Item Categorization */}
        <div className="bg-[rgba(241,245,243,0.5)] border border-[var(--border-input)] rounded-[var(--radius-md)] p-[17px] space-y-2">
          <h3 className="text-sm font-medium text-[var(--text-primary)]">
            Line Item Categorization
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Define how line items should be categorized for accounting
          </p>
          <div className="flex flex-col gap-2 pt-1">
            {categories.map((category, index) => (
              <div
                key={category.label}
                className="flex items-center justify-between h-5"
              >
                <span className="text-sm text-[var(--text-primary)]">
                  {category.label}
                </span>
                <Switch
                  checked={category.enabled}
                  onCheckedChange={() => toggleCategory(index)}
                  aria-label={`Toggle ${category.label}`}
                />
              </div>
            ))}
          </div>
        </div>
      </GlassCard>

      {/* Save button */}
      <div className="flex justify-end">
        <Button className="h-10 px-4 rounded-[var(--radius-sm)] bg-[var(--primary)] text-white font-medium text-sm cursor-pointer hover:bg-[var(--primary)]/90">
          <Save className="size-4" />
          Save Changes
        </Button>
      </div>
    </div>
  );
}
