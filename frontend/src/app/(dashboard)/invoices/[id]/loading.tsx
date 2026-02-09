import { Skeleton } from "@/components/ui/skeleton";
import { GlassCard } from "@/components/ui/glass-card";

export default function InvoiceReviewLoading() {
  return (
    <div className="flex flex-col gap-6">
      {/* Header skeleton */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Skeleton className="h-9 w-9 rounded-md" />
          <div className="flex flex-col gap-1.5">
            <Skeleton className="h-7 w-48" />
            <Skeleton className="h-4 w-32" />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 w-24 rounded-md" />
          <Skeleton className="h-9 w-28 rounded-md" />
          <Skeleton className="h-9 w-20 rounded-md" />
        </div>
      </div>

      {/* Email banner skeleton */}
      <Skeleton className="h-10 w-full rounded-xl" />

      {/* Two-column layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* PDF viewer skeleton */}
        <GlassCard className="flex flex-col gap-4 p-6">
          <Skeleton className="aspect-[8.5/11] w-full rounded-lg" />
          <div className="flex items-center justify-center gap-3">
            <Skeleton className="h-8 w-8 rounded-md" />
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-8 w-8 rounded-md" />
          </div>
        </GlassCard>

        {/* Right panel skeleton */}
        <div className="flex flex-col gap-6">
          {/* Metadata form skeleton */}
          <GlassCard className="flex flex-col gap-4 p-6">
            <Skeleton className="h-6 w-40" />
            <div className="grid grid-cols-2 gap-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex flex-col gap-1.5">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-9 w-full rounded-md" />
                </div>
              ))}
            </div>
          </GlassCard>

          {/* Line items table skeleton */}
          <GlassCard className="flex flex-col gap-4 p-6">
            <Skeleton className="h-6 w-32" />
            <div className="flex flex-col gap-2">
              <Skeleton className="h-10 w-full rounded-md" />
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full rounded-md" />
              ))}
            </div>
          </GlassCard>
        </div>
      </div>
    </div>
  );
}
