"use client";

import * as React from "react";
import { FileText, CircleCheck, CircleX } from "lucide-react";
import spinners from "unicode-animations";
import { cn } from "@/lib/utils";
import { formatStatusLabel } from "@/lib/invoice/invoice-status";
import type { InvoiceStatus } from "@/types/database";

const WAVE = spinners.waverows;

/**
 * Whimsical rotating verbs shown alongside the real stage description while
 * the pipeline is mid-flight. Pure UX flavor — keeps long OCR + LLM passes
 * (often 30-60s) from feeling stalled. Inspired by Claude Code's spinner
 * verbs. Cycled every THINKING_WORD_INTERVAL_MS.
 */
const THINKING_WORDS = [
  "Pondering",
  "Cogitating",
  "Ruminating",
  "Confabulating",
  "Marinating",
  "Brewing",
  "Distilling",
  "Calibrating",
  "Untangling",
  "Investigating",
  "Synthesizing",
  "Decoding",
  "Inferring",
  "Reasoning",
  "Sleuthing",
  "Mulling",
  "Tinkering",
  "Crunching",
] as const;
const THINKING_WORD_INTERVAL_MS = 2400;

/**
 * Tile a single base frame across `charWidth` braille characters so the whole
 * row is covered with the same animated wave pattern. The package's
 * `waverows` frames are 4 chars wide; tiling them gives a continuous flowing
 * wave across the entire bar without building a custom-sized animation.
 */
function tileFrame(baseFrame: string, charWidth: number): string {
  if (charWidth <= 0 || baseFrame.length === 0) return "";
  const repeats = Math.ceil(charWidth / baseFrame.length);
  return baseFrame.repeat(repeats).slice(0, charWidth);
}

/**
 * Wide animated wave that fills the row — replaces both the loading bar and
 * the right-side spinning circle during active states. The whole width is
 * filled with the `waverows` pattern (continuous flowing wave) rather than a
 * single sweeping bar. Width adapts to the container via ResizeObserver.
 *
 * Stops at terminal status: the icon + state-color bar take over and the card
 * no longer needs motion.
 */
function ScanLine() {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const [charWidth, setCharWidth] = React.useState(40);
  const [frame, setFrame] = React.useState(0);

  // Measure container → derive how many braille characters fit. Monospace
  // chars at the chosen text size render at roughly 9-10px wide; we round
  // down to be safe so we never overflow.
  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;

    const compute = () => {
      const px = el.getBoundingClientRect().width;
      const next = Math.max(8, Math.floor(px / 10));
      setCharWidth((prev) => (prev === next ? prev : next));
    };

    compute();
    const observer = new ResizeObserver(compute);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    const timer = window.setInterval(
      () => setFrame((f) => (f + 1) % WAVE.frames.length),
      WAVE.interval,
    );
    return () => window.clearInterval(timer);
  }, []);

  const display = tileFrame(WAVE.frames[frame] ?? "", charWidth);

  return (
    <div ref={containerRef} className="w-full overflow-hidden" aria-hidden="true">
      <span className="font-mono text-base leading-none text-primary whitespace-nowrap">
        {display}
      </span>
    </div>
  );
}

export interface UploadProgressCardProps {
  filename: string;
  status: InvoiceStatus | "uploading" | "skipped_duplicate";
  /** Progress percentage 0-100 */
  progress: number;
  error?: string;
  statusLabel?: string;
  /** ISO timestamp of the original upload, shown for skipped duplicates */
  duplicateUploadedAt?: string;
  className?: string;
}

type VisualState = "uploading" | "processing" | "completed" | "failed";

function mapStatusToVisual(
  status: InvoiceStatus | "uploading" | "skipped_duplicate"
): VisualState {
  switch (status) {
    case "uploading":
    case "uploaded":
    case "queued":
      return "uploading";
    case "processing":
      return "processing";
    case "ready_for_review":
    case "approved":
    case "exported":
    case "skipped_duplicate":
      return "completed";
    case "failed":
    case "cancelled":
      return "failed";
    default:
      return "uploading";
  }
}

/**
 * Per-visual-state styling for the terminal-state filled bar + trailing icon.
 * Active states (uploading/processing) intentionally don't have an icon —
 * the wide scan animation is the only motion in the row during those states.
 */
const stateConfig: Record<
  VisualState,
  {
    icon: React.ElementType | null;
    iconClass: string;
    barClass: string;
  }
> = {
  uploading: {
    icon: null,
    iconClass: "",
    barClass: "bg-blue-500",
  },
  processing: {
    icon: null,
    iconClass: "",
    barClass: "bg-amber-500",
  },
  completed: {
    icon: CircleCheck,
    iconClass: "text-success",
    barClass: "bg-success",
  },
  failed: {
    icon: CircleX,
    iconClass: "text-error",
    barClass: "bg-error",
  },
};

function formatUploadDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return iso;
  }
}

/**
 * Per-second creep applied to the displayed progress while the pipeline is
 * mid-stage. Server pushes coarse jumps (rotate→ocr→extract); without this,
 * the bar sits motionless during the slow OCR + LLM passes and the upload
 * feels frozen. Caps at 95% so we never overrun the real signal — terminal
 * status snaps to 100%.
 */
const CREEP_PER_SECOND = 0.6;
const CREEP_CEILING = 95;

export function UploadProgressCard({
  filename,
  status,
  progress,
  error,
  statusLabel,
  duplicateUploadedAt,
  className,
}: UploadProgressCardProps) {
  const visualState = mapStatusToVisual(status);
  const config = stateConfig[visualState];
  const Icon = config.icon;
  const serverProgress = Math.max(0, Math.min(100, progress));
  const isTerminal = visualState === "completed" || visualState === "failed";

  // Displayed progress monotonically increases. Snap forward when the server
  // reports higher progress; creep forward locally between server updates so
  // the bar visibly moves during long stages.
  const [displayedProgress, setDisplayedProgress] = React.useState(serverProgress);

  React.useEffect(() => {
    setDisplayedProgress((prev) => Math.max(prev, serverProgress));
  }, [serverProgress]);

  React.useEffect(() => {
    if (isTerminal) {
      setDisplayedProgress(100);
      return;
    }
    if (visualState !== "processing" && visualState !== "uploading") return;

    const interval = window.setInterval(() => {
      setDisplayedProgress((prev) => {
        const ceiling = Math.max(serverProgress, CREEP_CEILING);
        if (prev >= ceiling) return prev;
        return Math.min(ceiling, prev + CREEP_PER_SECOND);
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isTerminal, visualState, serverProgress]);

  const clampedProgress = Math.round(displayedProgress);
  const baseStatusLabel =
    statusLabel
    ?? (status === "uploading"
      ? "Uploading"
      : status === "skipped_duplicate"
        ? (duplicateUploadedAt
          ? `Already uploaded on ${formatUploadDate(duplicateUploadedAt)}`
          : "Skipped Duplicate")
      : visualState === "completed"
        ? "Completed"
        : formatStatusLabel(status));

  // Rotating "thinking word" prefixed to the real stage label during active
  // states. Pure flavor — doesn't change behavior. The actual stage label
  // (e.g., "Verifying document type…") still tells the user what's happening;
  // the verb just makes long waits feel less inert.
  const [thinkingIndex, setThinkingIndex] = React.useState(0);
  React.useEffect(() => {
    if (isTerminal) return;
    const timer = window.setInterval(
      () => setThinkingIndex((i) => (i + 1) % THINKING_WORDS.length),
      THINKING_WORD_INTERVAL_MS,
    );
    return () => window.clearInterval(timer);
  }, [isTerminal]);

  const showThinkingWord =
    !isTerminal && status !== "skipped_duplicate" && status !== "uploading";
  const resolvedStatusLabel = showThinkingWord
    ? `${THINKING_WORDS[thinkingIndex]} · ${baseStatusLabel}`
    : baseStatusLabel;

  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-xl border border-border/60 bg-card px-4 py-3 shadow-sm",
        className
      )}
      role="status"
      aria-label={`${filename}: ${resolvedStatusLabel}${clampedProgress < 100 ? `, ${clampedProgress}%` : ""}`}
    >
      <div className="shrink-0" aria-hidden="true">
        <FileText className="size-5 text-muted-foreground" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-sm font-medium text-foreground">
            {filename}
          </span>
          <span className="shrink-0 text-xs text-muted-foreground">
            {resolvedStatusLabel}
          </span>
        </div>
        <div
          className="mt-1.5 flex h-3 items-center"
          role="progressbar"
          aria-valuenow={clampedProgress}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          {isTerminal ? (
            // Terminal state: filled bar in the state color so completion
            // (or failure) stays legible at a glance even after the scan stops.
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted-foreground/20">
              <div
                className={cn(
                  "h-full rounded-full transition-all duration-700 ease-out",
                  config.barClass,
                )}
                style={{ width: "100%" }}
              />
            </div>
          ) : (
            <ScanLine />
          )}
        </div>
        {error && (
          <p className="mt-1 truncate text-xs text-error">{error}</p>
        )}
      </div>
      {/* Only render the trailing status icon for terminal states — during
          active states the wide scan animation is the only motion in the row,
          so a redundant spinning circle on the right gets dropped. */}
      {isTerminal && Icon && (
        <div className="shrink-0" aria-hidden="true">
          <Icon className={cn("size-4", config.iconClass)} />
        </div>
      )}
    </div>
  );
}
