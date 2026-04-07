"use client";

import { InboxSearch } from "./inbox-search";
import { InboxOrdering } from "./inbox-ordering";

export function InboxHeader() {
  return (
    <div className="flex items-center justify-end gap-2 pb-4 shrink-0 mr-[646px]">
      <InboxSearch />
      <InboxOrdering />
    </div>
  );
}
