interface WeekAtAGlanceProps {
  processed: number;
  approved: number;
  failed: number;
  pending: number;
}

export function WeekAtAGlance({
  processed,
  approved,
  failed,
  pending,
}: WeekAtAGlanceProps) {
  const tiles = [
    { label: "Processed", value: processed, toneClass: "text-foreground" },
    { label: "Approved", value: approved, toneClass: "text-emerald-600" },
    { label: "Failed", value: failed, toneClass: "text-red-600" },
    { label: "Pending", value: pending, toneClass: "text-amber-600" },
  ];

  return (
    <section
      aria-labelledby="week-glance-heading"
      className="flex flex-col gap-3"
    >
      <h2
        id="week-glance-heading"
        className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"
      >
        This week at a glance
      </h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map((t) => (
          <div
            key={t.label}
            className="rounded-lg border border-border bg-card/60 px-4 py-3"
          >
            <div className="text-xs text-muted-foreground">{t.label}</div>
            <div
              className={`mt-0.5 text-lg font-semibold tabular-nums ${t.toneClass}`}
            >
              {t.value}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
