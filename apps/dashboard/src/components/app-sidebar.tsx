"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Home,
  FileText,
  Upload,
  Mail,
  Settings,
  History,
  Users,
  PanelLeft,
} from "lucide-react";
import { LogoIcon } from "@/components/logo";
import { OrgSwitcher } from "@/components/org-switcher";
import { useUnreadCountContext } from "@/components/unread-count-provider";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";

const PIN_STORAGE_KEY = "sidebar-pinned-expanded";

// ---------------------------------------------------------------------------
// Sidebar dimensions
// ---------------------------------------------------------------------------

export const SIDEBAR_WIDTH_COLLAPSED = 70;
export const SIDEBAR_WIDTH_EXPANDED = 240;

// ---------------------------------------------------------------------------
// Nav structure
// ---------------------------------------------------------------------------

interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  badge?: number;
  disabled?: boolean;
}

interface NavSection {
  label?: string;
  items: NavItem[];
}

function useNavSections(): NavSection[] {
  const { count: unreadCount } = useUnreadCountContext();

  return [
    {
      items: [
        { title: "Home", href: "/home", icon: Home, badge: unreadCount > 0 ? unreadCount : undefined },
      ],
    },
    {
      label: "Invoice Processing",
      items: [
        { title: "Invoices", href: "/invoices", icon: FileText },
        { title: "Upload", href: "/upload", icon: Upload },
        { title: "History", href: "/history", icon: History },
      ],
    },
    {
      label: "Inbox",
      items: [
        { title: "Email Inbox", href: "/email-inbox", icon: Mail },
      ],
    },
    {
      label: "Workspace",
      items: [
        { title: "Team", href: "/settings/members", icon: Users },
        { title: "Settings", href: "/settings", icon: Settings },
      ],
    },
  ];
}

// ---------------------------------------------------------------------------
// Route matching (longest-prefix wins)
// ---------------------------------------------------------------------------

function routeMatchLength(pathname: string, href: string): number {
  if (href.includes("?")) return 0;
  if (pathname === href) return href.length;
  if (pathname.startsWith(`${href}/`)) return href.length;
  return 0;
}

function findBestMatch(pathname: string, sections: NavSection[]): string | null {
  let bestHref: string | null = null;
  let bestLen = 0;
  for (const section of sections) {
    for (const item of section.items) {
      const len = routeMatchLength(pathname, item.href);
      if (len > bestLen) {
        bestLen = len;
        bestHref = item.href;
      }
    }
  }
  return bestHref;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

const EASE = "cubic-bezier(0.4,0,0.2,1)";

export function AppSidebar() {
  const pathname = usePathname();
  const navSections = useNavSections();
  const activeHref = findBestMatch(pathname, navSections);

  // Pin state is persisted to localStorage so it survives reloads.
  // Default: collapsed (pinned = false).
  const [isPinned, setIsPinned] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  // Read persisted pin state on mount.
  useEffect(() => {
    try {
      const stored = localStorage.getItem(PIN_STORAGE_KEY);
      if (stored === "true") setIsPinned(true);
    } catch {
      // localStorage unavailable — fall back to default
    }
  }, []);

  // Sync pin state to a CSS variable the dashboard layout reads for its
  // left margin. Only pin state pushes content — hover peeks OVER content.
  useEffect(() => {
    document.documentElement.style.setProperty(
      "--sidebar-offset",
      isPinned ? "240px" : "70px"
    );
  }, [isPinned]);

  const togglePin = () => {
    setIsPinned((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(PIN_STORAGE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Effective expanded = pinned OR being hovered.
  const isExpanded = isPinned || isHovered;

  return (
    <aside
      className={cn(
        "fixed top-0 left-0 z-40 hidden h-svh flex-col border-r border-[var(--sidebar-border)] bg-[var(--sidebar-bg)] md:flex",
        "transition-[width] duration-200",
        isExpanded ? "w-[240px]" : "w-[70px]"
      )}
      style={{ transitionTimingFunction: EASE }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      aria-label="Main navigation"
    >
      {/* Logo header + pin toggle */}
      <div className="relative flex h-14 shrink-0 items-center border-b border-[var(--sidebar-border)]">
        <Link
          href="/home"
          className="absolute left-[22px] flex items-center"
          aria-label="Dashboard home"
        >
          <LogoIcon className="h-6 w-auto text-[var(--sidebar-text-active)]" />
        </Link>
        <button
          type="button"
          onClick={togglePin}
          aria-label={isPinned ? "Collapse sidebar" : "Pin sidebar open"}
          aria-pressed={isPinned}
          className={cn(
            "absolute right-3 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-md text-[var(--sidebar-text-muted)] transition-all duration-200 hover:bg-[var(--sidebar-bg-hover)] hover:text-[var(--sidebar-text-active)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/30",
            isExpanded ? "opacity-100" : "pointer-events-none opacity-0"
          )}
          style={{ transitionTimingFunction: EASE }}
          title={isPinned ? "Collapse sidebar" : "Keep sidebar open"}
        >
          <PanelLeft className="h-4 w-4" />
        </button>
      </div>

      {/* Org switcher — only renders when user has 2+ orgs; handles its own expanded/collapsed */}
      <div className="overflow-hidden">
        <OrgSwitcher isExpanded={isExpanded} />
      </div>

      {/* Nav sections */}
      <nav className="flex flex-1 flex-col gap-2 overflow-y-auto overflow-x-hidden pt-4 pb-1">
        {navSections.map((section, sectionIdx) => (
          <div
            key={sectionIdx}
            className={cn(
              sectionIdx > 0 &&
                isExpanded &&
                "border-t border-[var(--sidebar-border)] pt-2"
            )}
          >
            {section.label && (
              <div
                className={cn(
                  "overflow-hidden px-[22px] text-[12px] font-semibold uppercase tracking-wider text-[var(--sidebar-text-muted)]",
                  "transition-[height,opacity] duration-200",
                  isExpanded ? "h-5 opacity-100" : "h-0 opacity-0"
                )}
                style={{ transitionTimingFunction: EASE }}
              >
                {section.label}
              </div>
            )}
            <ul className={cn("flex flex-col gap-2", isExpanded && "mt-1")}>
              {section.items.map((item) => {
                const active = item.href === activeHref;
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <NavLink
                      href={item.href}
                      title={item.title}
                      icon={Icon}
                      badge={item.badge}
                      active={active}
                      disabled={item.disabled}
                      isExpanded={isExpanded}
                    />
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// NavLink
// ---------------------------------------------------------------------------

interface NavLinkProps {
  href: string;
  title: string;
  icon: LucideIcon;
  badge?: number;
  active: boolean;
  disabled?: boolean;
  isExpanded: boolean;
}

function NavLink({
  href,
  title,
  icon: Icon,
  badge,
  active,
  disabled,
  isExpanded,
}: NavLinkProps) {
  const content = (
    <div className="relative h-[40px]">
      {/* Active background — icon-only when collapsed, full-width when expanded.
          Square corners, matching Midday exactly. */}
      <div
        className={cn(
          "absolute left-[15px] top-0 h-[40px] border border-transparent",
          "transition-[width,background-color,border-color] duration-200",
          active &&
            "bg-[#f7f7f7] dark:bg-[#1c1c1c] border-[#e6e6e6] dark:border-[#2a2a2a]",
          isExpanded ? "w-[calc(100%-30px)]" : "w-[40px]"
        )}
        style={{ transitionTimingFunction: EASE }}
      />

      {/* Icon — fixed at left-[15px], same 40×40 box as the pill */}
      <div
        className={cn(
          "pointer-events-none absolute left-[15px] top-0 flex h-[40px] w-[40px] items-center justify-center",
          active
            ? "text-[var(--sidebar-text-active)]"
            : "text-[var(--sidebar-text)] group-hover:text-[var(--sidebar-text-active)]",
          "transition-colors duration-150"
        )}
      >
        <Icon className="h-4 w-4" />
      </div>

      {/* Label — appears on expand */}
      <div
        className={cn(
          "pointer-events-none absolute left-[55px] right-[20px] top-0 flex h-[40px] items-center gap-2",
          "transition-opacity duration-200",
          isExpanded ? "opacity-100 delay-75" : "opacity-0"
        )}
        style={{ transitionTimingFunction: EASE }}
      >
        <span
          className={cn(
            "truncate text-[14px]",
            active
              ? "font-bold text-[var(--sidebar-text-active)]"
              : "font-medium text-[var(--sidebar-text)] group-hover:text-[var(--sidebar-text-active)]"
          )}
        >
          {title}
        </span>
        {badge != null && badge > 0 && (
          <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--sidebar-badge-bg)] px-1.5 text-[11px] font-semibold leading-none text-[var(--sidebar-badge-text)]">
            {badge > 99 ? "99+" : badge}
          </span>
        )}
      </div>
    </div>
  );

  if (disabled) {
    return (
      <div className="group block opacity-40" aria-disabled="true">
        {content}
      </div>
    );
  }

  return (
    <Link href={href} className="group block">
      {content}
    </Link>
  );
}
