"use client";

/**
 * Full-viewport pulse skeleton shown while Univer chunk loads
 * or while the preview fetch is in flight.
 */

export function GridSkeleton() {
  return (
    <div className="flex h-full w-full flex-col bg-[#fafbfc]">
      {/* Toolbar placeholder */}
      <div className="flex h-10 items-center gap-3 border-b border-gray-200 bg-white px-3">
        <div
          className="animate-pulse rounded bg-gray-200"
          style={{ width: 140, height: 24 }}
        />
        <div
          className="animate-pulse rounded bg-gray-200"
          style={{ width: 80, height: 20 }}
        />
        <div
          className="animate-pulse rounded bg-gray-200"
          style={{ width: 120, height: 20 }}
        />
      </div>
      {/* Grid area */}
      <div className="flex-1 p-4">
        <div className="h-full w-full animate-pulse rounded-lg bg-gray-100" />
      </div>
    </div>
  );
}
