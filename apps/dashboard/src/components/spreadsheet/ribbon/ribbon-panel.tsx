"use client";

import { cn } from "@/lib/utils";

interface RibbonPanelProps {
  children: React.ReactNode;
  className?: string;
}

export function RibbonPanel({ children, className }: RibbonPanelProps) {
  return (
    <div className={cn("contents", className)}>
      {children}
    </div>
  );
}
