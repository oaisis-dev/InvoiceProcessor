"use client";

import { ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";

interface AskAnythingInputProps {
  className?: string;
}

/**
 * Disabled "Ask anything about your invoices..." input placeholder.
 *
 * Ships visually only for now — a "Coming soon" pill in the top-right
 * signals it's not wired up yet.
 */
export function AskAnythingInput({ className }: AskAnythingInputProps) {
  return (
    <div
      className={cn(
        "glass relative rounded-2xl p-4",
        className
      )}
    >
      <span
        aria-hidden="true"
        className="absolute right-3 top-3 inline-flex items-center rounded-full border border-border-input bg-white/50 px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.06em] text-text-secondary"
      >
        Coming soon
      </span>
      <div className="flex items-end gap-3">
        <textarea
          disabled
          aria-label="Ask anything about your invoices"
          placeholder="Ask anything about your invoices..."
          rows={2}
          className="flex-1 resize-none bg-transparent pr-24 text-[15px] leading-relaxed text-text-primary placeholder:text-text-secondary focus:outline-none disabled:cursor-not-allowed disabled:opacity-70"
        />
        <button
          type="button"
          disabled
          aria-label="Submit question"
          className="flex size-9 flex-shrink-0 items-center justify-center rounded-full bg-primary text-white opacity-50 disabled:cursor-not-allowed"
        >
          <ArrowUp className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
