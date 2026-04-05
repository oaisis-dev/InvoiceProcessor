import Link from "next/link";
import { AlertTriangle, ArrowRight } from "lucide-react";

interface DuplicateAlertInlineProps {
  count: number;
}

export function DuplicateAlertInline({ count }: DuplicateAlertInlineProps) {
  return (
    <div className="flex items-center justify-between rounded-[var(--radius-md)] border border-amber-200/60 bg-amber-50/50 px-4 py-3 backdrop-blur-sm">
      <div className="flex items-center gap-2.5">
        <AlertTriangle className="size-4 text-amber-600" aria-hidden="true" />
        <span className="text-[13px] font-medium text-amber-900">
          {count} suspected {count === 1 ? "duplicate" : "duplicates"}
        </span>
      </div>
      <Link
        href="/invoices?duplicateStatus=suspected"
        className="flex items-center gap-1 text-[12px] font-medium text-amber-700 transition-colors hover:text-amber-900"
      >
        Review
        <ArrowRight className="size-3" aria-hidden="true" />
      </Link>
    </div>
  );
}
