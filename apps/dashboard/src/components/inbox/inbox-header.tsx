"use client";

import dynamic from "next/dynamic";
import { InboxSearch } from "./inbox-search";
import { InboxTabs } from "./inbox-tabs";

// Dynamic import prevents SSR for this component — Radix UI generates
// internal IDs that differ between server and client, causing hydration mismatches.
const InboxOrdering = dynamic(
  () => import("./inbox-ordering").then((m) => ({ default: m.InboxOrdering })),
  { ssr: false },
);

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
