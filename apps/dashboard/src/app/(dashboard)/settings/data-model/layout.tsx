"use client";

/**
 * Data Model layout — renders all sub-pages as inline tabs within one shared
 * container. All tabs are mounted and kept alive so switching is instant.
 *
 * Data-model cleanup (plan: data-model-cleanup.md, Phase 1) — Categories and
 * Suggestions are hidden from the nav. Backend routes + pages stay on disk
 * so direct links keep rendering, but the tabs are gone until:
 *   - Categories: the classification pipeline returns (deferred — main plan).
 *   - Suggestions: a corrections-capture loop is built (deferred — separate
 *     plan). Phase 3 of the main refactor removed the pipeline writer, so
 *     the page is always empty today.
 * Sections was added in Phase 4 of the cleanup as a first-class admin
 * surface for org_sections (Phase 5c).
 */

import { useState } from "react";
import { cn } from "@/lib/utils";
import FieldsPage from "./fields/page";
import SectionsPage from "./sections/page";
import MappingsPage from "./mappings/page";
import NormalizationSettingsPage from "./normalization-settings/page";

const TABS = [
  { id: "fields", label: "Fields" },
  { id: "sections", label: "Sections" },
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
        {activeTab === "sections" && <SectionsPage />}
        {activeTab === "mappings" && <MappingsPage />}
        {activeTab === "settings" && <NormalizationSettingsPage />}
      </div>
    </div>
  );
}
