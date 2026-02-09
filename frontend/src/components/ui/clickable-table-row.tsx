"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";

interface ClickableTableRowProps extends React.ComponentProps<"tr"> {
  href: string;
}

/**
 * A table row that navigates to `href` when clicked or when Enter is pressed.
 * Clicks on interactive elements (buttons, links, inputs) inside the row are
 * not intercepted -- only clicks on the row background trigger navigation.
 */
export function ClickableTableRow({
  href,
  className,
  children,
  ...props
}: ClickableTableRowProps) {
  const router = useRouter();

  const handleClick = React.useCallback(
    (e: React.MouseEvent<HTMLTableRowElement>) => {
      // Don't navigate if the click was on an interactive element
      const target = e.target as HTMLElement;
      if (target.closest("a, button, input, select, textarea")) return;
      router.push(href);
    },
    [href, router]
  );

  const handleKeyDown = React.useCallback(
    (e: React.KeyboardEvent<HTMLTableRowElement>) => {
      if (e.key === "Enter") {
        // Don't navigate if focus is on an interactive element inside the row
        const target = e.target as HTMLElement;
        if (target.closest("a, button, input, select, textarea")) return;
        e.preventDefault();
        router.push(href);
      }
    },
    [href, router]
  );

  return (
    <tr
      data-slot="table-row"
      tabIndex={0}
      role="link"
      aria-label={`View details`}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      className={cn(
        "hover:bg-muted/50 data-[state=selected]:bg-muted border-b transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset",
        className
      )}
      {...props}
    >
      {children}
    </tr>
  );
}
