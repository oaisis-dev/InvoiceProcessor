"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { useMountEffect } from "@/hooks/use-mount-effect";

export function getGreetingForHour(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

interface HomeGreetingProps {
  firstName: string | null;
  className?: string;
}

/**
 * Left-aligned midday-style serif greeting hero.
 *
 * The greeting text is computed on the client so we can honour the user's
 * local timezone (server-side rendering would otherwise use the server TZ).
 * Until the client effect runs, we render "Hello" as a neutral fallback that
 * won't trigger a hydration mismatch.
 */
export function HomeGreeting({ firstName, className }: HomeGreetingProps) {
  const [greeting, setGreeting] = useState<string>("Hello");

  useMountEffect(() => {
    setGreeting(getGreetingForHour(new Date().getHours()));
  });

  const suffix = firstName ? `, ${firstName}` : "";

  return (
    <h1
      className={cn(
        "font-[family-name:var(--font-hedvig-serif)] text-[38px] font-normal leading-[1.1] tracking-[-0.02em] text-text-primary",
        className
      )}
    >
      {greeting}
      {suffix}
    </h1>
  );
}
