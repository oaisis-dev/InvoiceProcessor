import { GlassCard } from "@/components/ui/glass-card";
import { Skeleton } from "@/components/ui/skeleton";

function TableRowSkeleton() {
  return (
    <div className="flex items-center gap-4 px-6 py-3 border-b border-[var(--border-input)] last:border-0">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-4 w-16" />
      <div className="flex gap-1 flex-1">
        <Skeleton className="h-5 w-28 rounded-full" />
        <Skeleton className="h-5 w-28 rounded-full" />
      </div>
      <div className="flex gap-1 ml-auto">
        <Skeleton className="size-8 rounded-md" />
        <Skeleton className="size-8 rounded-md" />
      </div>
    </div>
  );
}

export default function VendorRulesLoading() {
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <Skeleton className="h-8 w-36" />
          <Skeleton className="mt-2 h-5 w-80" />
        </div>
        <Skeleton className="h-9 w-28 rounded-md" />
      </div>

      {/* Table skeleton */}
      <GlassCard>
        {/* Table header */}
        <div className="flex items-center gap-4 px-6 py-3 border-b border-[var(--border-input)]">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-4 w-16" />
          <Skeleton className="h-4 w-28 flex-1" />
          <Skeleton className="h-4 w-16 ml-auto" />
        </div>
        {/* Table rows */}
        {Array.from({ length: 4 }).map((_, i) => (
          <TableRowSkeleton key={i} />
        ))}
      </GlassCard>
    </div>
  );
}
