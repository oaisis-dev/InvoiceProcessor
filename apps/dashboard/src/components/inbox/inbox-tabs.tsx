"use client";

import { startTransition, useEffect, useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import { useInboxFilterParams } from "@/hooks/use-inbox-filter-params";

export function InboxTabs() {
  const { params, setParams } = useInboxFilterParams();
  const currentTab = params.tab ?? "all";

  // Defer rendering until after hydration. The useQueryStates hook from
  // nuqs returns defaults during SSR (no access to URL search params),
  // then re-reads the actual URL post-hydration — that extra render
  // desynchronizes React's useId counter, and Radix's auto-generated
  // tab IDs come out different on server vs client. Render a sized
  // placeholder on the first pass so layout doesn't shift when the
  // real tabs mount a tick later.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    startTransition(() => {
      setMounted(true);
    });
  }, []);

  if (!mounted) {
    return <div className="flex items-center p-0 h-[26px] min-w-[120px]" aria-hidden />;
  }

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
          className="relative flex items-center pr-3 py-1 text-sm text-muted-foreground transition-colors rounded-md data-[state=active]:text-foreground data-[state=active]:font-medium"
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
