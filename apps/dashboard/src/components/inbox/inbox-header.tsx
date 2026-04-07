"use client";

import { InboxSearch } from "./inbox-search";
import { InboxOrdering } from "./inbox-ordering";

export function InboxHeader() {
  return (
    <div className="flex items-center justify-between px-4 py-3 pr-[630px]">
      <div />
      <div className="flex items-center gap-2">
        <InboxSearch />
        <InboxOrdering />
      </div>
    </div>
  );
}
