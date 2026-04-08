"use client";

import { InboxSearch } from "./inbox-search";
import { InboxOrdering } from "./inbox-ordering";
import { InboxTabs } from "./inbox-tabs";

export function InboxHeader() {
  return (
    <div className="flex items-center gap-2 pb-4 shrink-0 mr-[646px]">
      <InboxTabs />
      <div className="ml-auto flex items-center gap-2">
        <InboxSearch />
        <InboxOrdering />
      </div>
    </div>
  );
}
