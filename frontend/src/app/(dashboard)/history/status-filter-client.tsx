"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { ProcessingJobStatus } from "@/types/database";

export function StatusFilter({
  currentStatus,
  statuses,
  labels,
}: {
  currentStatus: ProcessingJobStatus | null;
  statuses: ProcessingJobStatus[];
  labels: Record<ProcessingJobStatus, string>;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const handleSelect = useCallback(
    (status: ProcessingJobStatus | null) => {
      const params = new URLSearchParams(searchParams.toString());
      // Reset to page 1 when changing filters
      params.delete("page");
      if (status) {
        params.set("status", status);
      } else {
        params.delete("status");
      }
      const qs = params.toString();
      router.push(qs ? `/history?${qs}` : "/history", { scroll: false });
    },
    [router, searchParams]
  );

  return (
    <ToggleGroup
      type="single"
      value={currentStatus ?? "all"}
      onValueChange={(value) => {
        if (!value) return;
        handleSelect(value === "all" ? null : (value as ProcessingJobStatus));
      }}
      aria-label="Filter by status"
      className="flex flex-wrap items-center gap-2"
    >
      <ToggleGroupItem value="all" aria-label="All statuses">
        All
      </ToggleGroupItem>
      {statuses.map((status) => (
        <ToggleGroupItem
          key={status}
          value={status}
          aria-label={labels[status]}
        >
          {labels[status]}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
