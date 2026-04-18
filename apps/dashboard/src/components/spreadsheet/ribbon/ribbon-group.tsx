"use client";

import { cn } from "@/lib/utils";

interface RibbonGroupProps {
  label?: string;
  children: React.ReactNode;
  className?: string;
  /** Show a vertical divider after this group */
  separator?: boolean;
}

export function RibbonGroup({
  label,
  children,
  className,
  separator = true,
}: RibbonGroupProps) {
  return (
    <>
      <div className={cn("flex items-center gap-0.5 px-1", className)} title={label}>
        {children}
      </div>
      {separator && <div className="w-px h-5 bg-border mx-0.5 shrink-0" />}
    </>
  );
}
