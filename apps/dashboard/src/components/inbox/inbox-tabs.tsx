"use client";

import * as Tabs from "@radix-ui/react-tabs";
import { useInboxFilterParams } from "@/hooks/use-inbox-filter-params";
import { cn } from "@/lib/utils";

export function InboxTabs() {
  const { params, setParams } = useInboxFilterParams();
  const currentTab = params.tab ?? "all";

  return (
    <Tabs.Root
      value={currentTab}
      onValueChange={(value) => setParams({ tab: value as "all" | "other" })}
    >
      <Tabs.List className="flex items-center p-0">
        <Tabs.Trigger
          value="all"
          className="relative flex items-center px-3 py-1 text-sm text-[#999] transition-colors rounded-md data-[state=active]:text-white"
        >
          All
        </Tabs.Trigger>
      </Tabs.List>
    </Tabs.Root>
  );
}
