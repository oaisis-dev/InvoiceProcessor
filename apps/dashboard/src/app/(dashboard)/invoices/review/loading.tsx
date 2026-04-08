import { Skeleton } from "@/components/ui/skeleton";

export default function ReviewLoading() {
  return (
    <div className="flex h-[calc(100vh-64px)] -m-4 md:-m-6">
      {/* Sidebar skeleton */}
      <div className="w-[260px] border-r border-border p-4 space-y-3">
        <Skeleton className="h-9 w-full rounded-md" />
        <Skeleton className="h-5 w-24" />
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-md" />
          ))}
        </div>
      </div>
      {/* Form skeleton */}
      <div className="flex-1 p-6 space-y-6">
        <Skeleton className="h-8 w-48" />
        <div className="space-y-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full rounded-md" />
          ))}
        </div>
      </div>
      {/* PDF skeleton */}
      <div className="w-[40%] border-l border-border bg-muted/30" />
    </div>
  );
}
