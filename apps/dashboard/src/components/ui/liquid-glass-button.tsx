import * as React from "react";
import { cn } from "@/lib/utils";

type LiquidGlassButtonSize = "sm" | "default" | "lg";

interface LiquidGlassButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  size?: LiquidGlassButtonSize;
}

function LiquidGlassButton({
  children,
  className,
  size = "default",
  ...props
}: LiquidGlassButtonProps) {
  const sizeClass =
    size === "sm"
      ? "liquid-glass-btn--sm"
      : size === "lg"
        ? "liquid-glass-btn--lg"
        : "";

  return (
    <div className="liquid-glass-wrap">
      <button
        className={cn("liquid-glass-btn", sizeClass, className)}
        {...props}
      >
        <span>{children}</span>
      </button>
      <div className="liquid-glass-shadow" aria-hidden="true" />
    </div>
  );
}

export { LiquidGlassButton };
export type { LiquidGlassButtonProps };
