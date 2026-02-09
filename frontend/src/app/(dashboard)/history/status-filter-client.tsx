"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";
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
      router.push(qs ? `/history?${qs}` : "/history");
    },
    [router, searchParams]
  );

  return (
    <div role="group" aria-label="Filter by status" className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => handleSelect(null)}
        aria-pressed={currentStatus === null}
        className={`inline-flex h-8 cursor-pointer items-center rounded-[var(--radius-sm)] px-3 text-[14px] font-medium tracking-[-0.15px] transition-colors ${
          currentStatus === null
            ? "bg-primary text-white shadow-[var(--shadow-button)]"
            : "border border-border-input bg-bg-page text-text-primary hover:bg-primary-05"
        }`}
      >
        All
      </button>
      {statuses.map((status) => (
        <button
          key={status}
          type="button"
          onClick={() => handleSelect(status)}
          aria-pressed={currentStatus === status}
          className={`inline-flex h-8 cursor-pointer items-center rounded-[var(--radius-sm)] px-3 text-[14px] font-medium tracking-[-0.15px] transition-colors ${
            currentStatus === status
              ? "bg-primary text-white shadow-[var(--shadow-button)]"
              : "border border-border-input bg-bg-page text-text-primary hover:bg-primary-05"
          }`}
        >
          {labels[status]}
        </button>
      ))}
    </div>
  );
}
