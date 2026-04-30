import * as React from "react";
import { cn } from "@/lib/utils";

const CARD_BASE =
  "flex h-full flex-col rounded-lg border border-border bg-card shadow-sm";

const HEADER_BASE =
  "flex min-h-[44px] items-center justify-between gap-3 border-b border-border px-5 py-3";

const BODY_BASE = "px-5 py-4";

const FOOTER_BASE =
  "flex flex-wrap items-center gap-2 border-t border-border px-5 py-3";

const SECTION_BASE = "flex w-full flex-col gap-3";

const SECTION_HEADING_ROW =
  "flex h-9 items-center justify-between gap-3";

const SECTION_HEADING_TITLE = "text-base font-semibold text-foreground";

type DivProps = React.ComponentProps<"div">;

function DashboardCard({ className, ...props }: DivProps) {
  return <div data-slot="dashboard-card" className={cn(CARD_BASE, className)} {...props} />;
}

function DashboardCardHeader({ className, ...props }: DivProps) {
  return (
    <header
      data-slot="dashboard-card-header"
      className={cn(HEADER_BASE, className)}
      {...props}
    />
  );
}

function DashboardCardBody({ className, ...props }: DivProps) {
  return <div data-slot="dashboard-card-body" className={cn(BODY_BASE, className)} {...props} />;
}

function DashboardCardFooter({ className, ...props }: DivProps) {
  return (
    <div
      data-slot="dashboard-card-footer"
      className={cn(FOOTER_BASE, className)}
      {...props}
    />
  );
}

function DashboardSection({ className, ...props }: DivProps) {
  return <section data-slot="dashboard-section" className={cn(SECTION_BASE, className)} {...props} />;
}

type DashboardSectionHeadingProps = Omit<React.ComponentProps<"div">, "title"> & {
  title: React.ReactNode;
  titleId?: string;
  action?: React.ReactNode;
};

function DashboardSectionHeading({
  title,
  titleId,
  action,
  className,
  ...props
}: DashboardSectionHeadingProps) {
  return (
    <div
      data-slot="dashboard-section-heading"
      className={cn(SECTION_HEADING_ROW, className)}
      {...props}
    >
      <h2 id={titleId} className={SECTION_HEADING_TITLE}>
        {title}
      </h2>
      {action ? <div className="flex shrink-0 items-center">{action}</div> : null}
    </div>
  );
}

export {
  DashboardCard,
  DashboardCardHeader,
  DashboardCardBody,
  DashboardCardFooter,
  DashboardSection,
  DashboardSectionHeading,
};
