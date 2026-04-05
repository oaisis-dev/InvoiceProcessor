import * as React from "react";
import { cn } from "@/lib/utils";

// Flat-bordered card styled after Midday's settings cards: no glass, no shadow,
// square corners, thin border, neutral background. Used throughout the
// settings area so each concern ("Organization name", "Export format", etc.)
// gets its own card with header + content + footer.

export const SettingsCard = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<"div"> & { destructive?: boolean }
>(({ className, destructive, ...props }, ref) => (
  <div
    ref={ref}
    data-slot="settings-card"
    className={cn(
      "flex flex-col bg-[var(--dashboard-panel)] border",
      destructive
        ? "border-red-300 dark:border-red-900/60"
        : "border-[var(--dashboard-hairline)]/60",
      className,
    )}
    {...props}
  />
));
SettingsCard.displayName = "SettingsCard";

export function SettingsCardHeader({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="settings-card-header"
      className={cn("flex flex-col gap-1.5 px-6 pt-6 pb-2", className)}
      {...props}
    />
  );
}

export function SettingsCardTitle({
  className,
  ...props
}: React.ComponentProps<"h3">) {
  return (
    <h3
      data-slot="settings-card-title"
      className={cn(
        "text-base font-semibold leading-none text-[var(--text-primary)]",
        className,
      )}
      {...props}
    />
  );
}

export function SettingsCardDescription({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="settings-card-description"
      className={cn(
        "text-sm leading-relaxed text-[var(--text-secondary)]",
        className,
      )}
      {...props}
    />
  );
}

export function SettingsCardContent({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="settings-card-content"
      className={cn("px-6 pb-6 pt-2", className)}
      {...props}
    />
  );
}

export function SettingsCardFooter({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="settings-card-footer"
      className={cn(
        "flex items-center justify-between border-t border-[var(--dashboard-hairline)]/60 px-6 py-3 text-xs text-[var(--text-secondary)]",
        className,
      )}
      {...props}
    />
  );
}
