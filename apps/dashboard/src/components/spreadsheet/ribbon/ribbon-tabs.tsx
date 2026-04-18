"use client";

import { useState, useCallback } from "react";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface RibbonTabDef {
  /** Unique key for this tab */
  id: string;
  /** Label displayed in the tab trigger */
  label: string;
  /** The ribbon panel content shown when this tab is active */
  content: React.ReactNode;
}

interface RibbonTabsProps {
  tabs: RibbonTabDef[];
  /** Default selected tab id (defaults to first) */
  defaultTab?: string;
  /** Controlled selected tab */
  activeTab?: string;
  /** Callback when tab changes */
  onTabChange?: (tabId: string) => void;
  className?: string;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function RibbonTabs({
  tabs,
  defaultTab,
  activeTab: controlledTab,
  onTabChange,
  className,
}: RibbonTabsProps) {
  const [internalTab, setInternalTab] = useState(
    defaultTab ?? tabs[0]?.id ?? "",
  );

  const activeTab = controlledTab ?? internalTab;

  const handleTabClick = useCallback(
    (tabId: string) => {
      if (!controlledTab) setInternalTab(tabId);
      onTabChange?.(tabId);
    },
    [controlledTab, onTabChange],
  );

  const activeContent = tabs.find((t) => t.id === activeTab)?.content;

  return (
    <div
      className={cn(
        "flex items-center bg-white dark:bg-[#1e1e1e] border-b border-[#e0e0e0] dark:border-[#3a3a3a] px-1 h-8",
        className,
      )}
    >
      {/* Tab triggers */}
      {tabs.map((tab) => {
        const isActive = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => handleTabClick(tab.id)}
            className={cn(
              "shrink-0 px-2.5 py-1 text-xs font-medium select-none transition-colors rounded-md",
              isActive
                ? "bg-[#e8f0fe] dark:bg-[#2a3a4a] text-foreground"
                : "text-muted-foreground hover:text-foreground hover:bg-[#f0f0f0] dark:hover:bg-[#333]",
            )}
          >
            {tab.label}
          </button>
        );
      })}

      {/* Divider */}
      <div className="w-px h-5 bg-border mx-1.5 shrink-0" />

      {/* Active ribbon panel content (inline, same row) */}
      {activeContent}
    </div>
  );
}
