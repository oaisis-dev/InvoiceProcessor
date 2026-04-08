"use client";

import * as Tabs from "@radix-ui/react-tabs";
import { useInboxFilterParams } from "@/hooks/use-inbox-filter-params";

export function InboxTabs() {
  const { params, setParams } = useInboxFilterParams();
  const currentTab = params.tab ?? "all";

  return (
    <Tabs.Root
      value={currentTab}
      onValueChange={(value) =>
        setParams({
          tab: value as "all" | "folders",
          folder: null,
          groupBy: value === "folders" ? (params.groupBy ?? "vendor") : null,
        })
      }
    >
      <Tabs.List className="flex items-center p-0">
        <Tabs.Trigger
          value="all"
          className="relative flex items-center px-3 py-1 text-sm text-muted-foreground transition-colors rounded-md data-[state=active]:text-foreground data-[state=active]:font-medium"
        >
          All
        </Tabs.Trigger>
        <Tabs.Trigger
          value="folders"
          className="relative flex items-center px-3 py-1 text-sm text-muted-foreground transition-colors rounded-md data-[state=active]:text-foreground data-[state=active]:font-medium"
        >
          Folders
        </Tabs.Trigger>
      </Tabs.List>
    </Tabs.Root>
  );
}
