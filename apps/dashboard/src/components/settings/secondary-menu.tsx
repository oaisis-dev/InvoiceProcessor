"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

type Item = {
  path: string;
  label: string;
  /** When set, the item is active if the pathname starts with this prefix. */
  matchPrefix?: string;
};

type Props = {
  items: Item[];
};

// Horizontal underline-style tab nav used as the in-page settings header,
// matching Midday's SecondaryMenu (text-[#606060] muted, active item is
// primary colour + bold + underline offset).
export function SecondaryMenu({ items }: Props) {
  const pathname = usePathname();

  return (
    <nav className="py-4">
      <ul className="flex space-x-6 overflow-auto text-sm scrollbar-hide">
        {items.map((item) => {
          const isActive = item.matchPrefix
            ? pathname === item.path ||
              pathname.startsWith(`${item.matchPrefix}/`)
            : pathname === item.path;
          return (
            <Link
              key={item.path}
              href={item.path}
              prefetch
              className={cn(
                "text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]",
                isActive &&
                  "text-[var(--text-primary)] font-medium underline underline-offset-8",
              )}
            >
              <span>{item.label}</span>
            </Link>
          );
        })}
      </ul>
    </nav>
  );
}
