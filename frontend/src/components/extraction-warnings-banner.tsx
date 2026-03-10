"use client";

import { AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";

type ExtractionRecommendation = {
  type?: string;
  message?: string;
};

interface ExtractionWarningsBannerProps {
  recommendations: ExtractionRecommendation[];
  className?: string;
}

export function ExtractionWarningsBanner({
  recommendations,
  className,
}: ExtractionWarningsBannerProps) {
  if (recommendations.length === 0) return null;

  return (
    <div
      role="alert"
      className={cn(
        "rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800",
        className
      )}
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
        <div>
          <p className="font-medium">Extraction warnings</p>
          <ul className="mt-2 space-y-1 pl-4 text-xs text-amber-700">
            {recommendations.map((rec, idx) => (
              <li key={`${rec.type ?? "warning"}-${idx}`} className="list-disc">
                {rec.message ?? "This value may be inaccurate — please verify against the original invoice."}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
