import { Skeleton } from "@/components/ui/skeleton";

function CardSkeleton({ rows = 1 }: { rows?: number }) {
  return (
    <div className="flex flex-col border border-[var(--dashboard-hairline)]/60 bg-[var(--dashboard-panel)]">
      <div className="flex flex-col gap-2 px-6 pt-6 pb-2">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-4 w-72" />
      </div>
      <div className="space-y-3 px-6 pb-6 pt-2">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-9 w-[300px]" />
        ))}
      </div>
      <div className="flex items-center justify-between border-t border-[var(--dashboard-hairline)]/60 px-6 py-3">
        <Skeleton className="h-3 w-48" />
        <Skeleton className="h-8 w-16" />
      </div>
    </div>
  );
}

export default function SettingsLoading() {
  return (
    <div className="space-y-6">
      <CardSkeleton />
      <CardSkeleton />
      <CardSkeleton />
      <CardSkeleton rows={3} />
    </div>
  );
}
