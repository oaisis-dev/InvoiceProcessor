"use client";

import {
  MdArrowUpward,
  MdBolt,
  MdOutlineAdd,
  MdOutlineAddLink,
} from "react-icons/md";
import { cn } from "@/lib/utils";

interface AskAnythingInputProps {
  className?: string;
}

/**
 * Disabled "How can I help you today?" input placeholder styled after
 * the Midday chat input. Visual only — not yet wired up.
 */
export function AskAnythingInput({ className }: AskAnythingInputProps) {
  return (
    <div className={cn("glass relative rounded-2xl", className)}>
      <div className="relative px-4 pt-4 pb-2.5 min-h-[52px]">
        <div className="text-sm leading-[22px] text-text-secondary/60 select-none font-semibold">
          Hey! This feature to ask questions and gain insights from your invoices is in the works and will be coming soon.
        </div>
      </div>

      <div className="flex items-center justify-between px-3 pb-2.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled
            aria-label="Add attachment"
            className="flex h-6 items-center cursor-not-allowed"
          >
            <MdOutlineAdd
              size={16}
              className="text-text-secondary/60"
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            disabled
            aria-label="Suggestions"
            className="flex h-6 items-center cursor-not-allowed"
          >
            <MdBolt
              size={16}
              className="text-text-secondary/60"
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            disabled
            aria-label="Mention app"
            className="flex h-6 items-center text-sm font-medium text-text-secondary/60 cursor-not-allowed"
          >
            @
          </button>

          <button
            type="button"
            disabled
            aria-label="Connect"
            className="flex h-6 items-center cursor-not-allowed"
          >
            <MdOutlineAddLink
              size={16}
              className="-rotate-45 text-text-secondary/60"
              aria-hidden="true"
            />
          </button>
        </div>

        <button
          type="button"
          disabled
          aria-label="Submit question"
          className="flex size-7 items-center justify-center bg-primary text-primary-foreground opacity-60 cursor-not-allowed dark:text-white"
        >
          <MdArrowUpward className="size-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
