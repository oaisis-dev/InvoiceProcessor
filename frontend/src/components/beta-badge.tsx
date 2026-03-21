import { cn } from "@/lib/utils";

interface BetaBadgeProps {
  className?: string;
}

export function BetaBadge({ className }: BetaBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border border-[var(--primary)]/15 bg-[var(--primary)]/[0.08] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.24em] text-[var(--primary)] shadow-[0_1px_2px_rgba(39,101,61,0.08)] backdrop-blur-sm",
        className
      )}
    >
      Beta
    </span>
  );
}
