import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const statusBadgeVariants = cva(
  "inline-flex items-center justify-center rounded-full px-3 py-1 text-xs font-semibold leading-4 whitespace-nowrap",
  {
    variants: {
      variant: {
        success: "bg-[rgba(22,163,74,0.12)] text-[#15803d]",
        warning: "bg-[rgba(217,119,6,0.12)] text-[#b45309]",
        error: "bg-[rgba(220,38,38,0.12)] text-[#dc2626]",
      },
    },
    defaultVariants: {
      variant: "success",
    },
  }
);

type StatusBadgeProps = React.ComponentPropsWithoutRef<"span"> &
  VariantProps<typeof statusBadgeVariants>;

function StatusBadge({ className, variant, children, ...props }: StatusBadgeProps) {
  return (
    <span
      data-slot="status-badge"
      className={cn(statusBadgeVariants({ variant }), className)}
      {...props}
    >
      {children}
    </span>
  );
}

export { StatusBadge, statusBadgeVariants };
export type { StatusBadgeProps };
