export default function DashboardLoading() {
  return (
    <div className="flex flex-col gap-6 animate-in fade-in duration-300">
      <div className="h-10 w-48 rounded-lg bg-muted/50 animate-pulse" />
      <div className="h-24 w-full rounded-xl bg-muted/30 animate-pulse" />
    </div>
  );
}
