export default function InvoicesLoading() {
  return (
    <div className="flex flex-col gap-6 animate-in fade-in duration-300">
      {/* Header placeholder */}
      <div>
        <div className="h-9 w-32 rounded-lg bg-muted/50 animate-pulse" />
        <div className="mt-4 flex gap-4">
          <div className="h-5 w-16 rounded bg-muted/30 animate-pulse" />
          <div className="h-5 w-16 rounded bg-muted/30 animate-pulse" />
          <div className="h-5 w-16 rounded bg-muted/30 animate-pulse" />
        </div>
      </div>
    </div>
  );
}
