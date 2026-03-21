import { GlassCard } from "@/components/ui/glass-card";
import { Skeleton } from "@/components/ui/skeleton";

function FilterBarSkeleton() {
  return (
    <GlassCard className="p-[25px]">
      <div className="flex items-center gap-2">
        <Skeleton className="h-8 w-14 rounded-[8px]" />
        <Skeleton className="h-8 w-20 rounded-[8px]" />
        <Skeleton className="h-8 w-20 rounded-[8px]" />
        <Skeleton className="h-8 w-24 rounded-[8px]" />
        <Skeleton className="h-8 w-18 rounded-[8px]" />
      </div>
    </GlassCard>
  );
}

function TableRowSkeleton() {
  return (
    <div className="flex items-center gap-4 py-4">
      <Skeleton className="h-4 w-20" />
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-4 w-20" />
      <Skeleton className="h-5 w-20 rounded-full" />
      <Skeleton className="h-4 w-14" />
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-5 w-20 rounded-full" />
    </div>
  );
}

export default function HistoryLoading() {
  return (
    <div className="flex flex-col gap-6">
      {/* Page heading skeleton */}
      <div>
        <Skeleton className="h-8 w-48" />
        <Skeleton className="mt-2 h-5 w-72" />
      </div>

      {/* Filter bar */}
      <FilterBarSkeleton />

      {/* Table skeleton */}
      <GlassCard>
        <div className="px-6 pt-6 pb-2">
          <Skeleton className="h-4 w-32" />
        </div>
        <div className="px-6 pb-6">
          {/* Header row */}
          <div className="flex items-center gap-4 border-b border-border-input pb-3">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-14" />
            <Skeleton className="h-4 w-14" />
            <Skeleton className="h-4 w-18" />
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-16" />
          </div>
          {/* Data rows */}
          {Array.from({ length: 10 }).map((_, i) => (
            <TableRowSkeleton key={i} />
          ))}
        </div>
      </GlassCard>
    </div>
  );
}
