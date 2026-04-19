"use client";

/**
 * Data Model layout — renders all sub-pages as inline tabs within one table
 * container. All tabs are mounted and kept alive so switching is instant.
 */

import { useState } from "react";
import { cn } from "@/lib/utils";
import FieldsPage from "./fields/page";
import CategoriesPage from "./categories/page";
import MappingsPage from "./mappings/page";
import NormalizationSettingsPage from "./normalization-settings/page";

const TABS = [
  { id: "fields", label: "Fields" },
  { id: "categories", label: "Categories" },
  { id: "mappings", label: "Mappings" },
  { id: "settings", label: "Settings" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export default function DataModelLayout({
  children: _children,
}: {
  children: React.ReactNode;
}) {
  const [activeTab, setActiveTab] = useState<TabId>("fields");

  return (
    <div className="rounded-lg border border-border overflow-hidden bg-background">
      <div className="flex items-center gap-1 px-3 py-2 border-b border-border bg-muted/20">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={cn(
              "px-3 py-1 text-sm font-medium transition-all cursor-pointer rounded-md",
              activeTab === id
                ? "bg-[var(--primary)] text-[var(--primary-foreground)] shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="p-4">
        {activeTab === "fields" && <FieldsPage />}
        {activeTab === "categories" && <CategoriesPage />}
        {activeTab === "mappings" && <MappingsPage />}
        {activeTab === "settings" && <NormalizationSettingsPage />}
      </div>
    </div>
  );
}
