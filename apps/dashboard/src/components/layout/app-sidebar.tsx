"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  Building2,
  ChevronDown,
  FileText,
  Home,
  Mail,
  Moon,
  PanelLeft,
  Settings,
  Sun,
  Users,
} from "lucide-react";
import { useTheme } from "next-themes";
import { OrgSwitcher } from "@/components/layout/org-switcher";
import { useUnreadCountContext } from "@/components/notifications/unread-count-provider";
import { useUploadModal } from "@/components/upload/upload-modal-context";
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

interface NavChild {
  title: string;
  href: string;
  /** If set, the child behaves as a button instead of a Link. */
  onClick?: () => void;
}

interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  badge?: number;
  disabled?: boolean;
  children?: NavChild[];
}

interface NavSection {
  label?: string;
  items: NavItem[];
}

const SETTINGS_CHILDREN: NavChild[] = [
  { title: "General", href: "/settings" },
  { title: "Billing", href: "/settings/billing" },
  { title: "Members", href: "/settings/members" },
  { title: "Data Model", href: "/settings/data-model" },
  { title: "Notifications", href: "/settings/notifications" },
  { title: "Security", href: "/settings/security" },
];

function useNavSections(): NavSection[] {
  const { count: unreadCount } = useUnreadCountContext();
  const { open: openUploadModal } = useUploadModal();

  return useMemo(() => [
    {
      items: [
        {
          title: "Home",
          href: "/home",
          icon: Home,
          badge: unreadCount > 0 ? unreadCount : undefined,
        },
      ],
    },
    {
      label: "Invoice Processing",
      items: [
        {
          title: "Invoices",
          href: "/invoices",
          icon: FileText,
          children: [
            { title: "Excel Files", href: "/invoices/excel-files" },
            { title: "Upload", href: "/upload", onClick: openUploadModal },
            { title: "History", href: "/invoices?tab=history" },
          ],
        },
      ],
    },
    {
      label: "Email Inbox",
      items: [{ title: "Inbox", href: "/email-inbox", icon: Mail }],
    },
    {
      label: "Workspace",
      items: [
        { title: "Company", href: "/settings/members", icon: Users },
        {
          title: "Settings",
          href: "/settings",
          icon: Settings,
          children: SETTINGS_CHILDREN,
        },
      ],
    },
  ], [unreadCount, openUploadModal]);
}

// ---------------------------------------------------------------------------
// Route matching (longest-prefix wins)
// ---------------------------------------------------------------------------

function routeMatchLength(pathname: string, href: string): number {
  // Strip query/hash so top-level items like /invoices still match paths
  // reached via query-scoped children (e.g. /invoices?tab=history).
  const basePath = href.split(/[?#]/)[0] ?? href;
  if (pathname === basePath) return basePath.length;
  if (pathname.startsWith(`${basePath}/`)) return basePath.length;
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

function parseHref(href: string): { path: string; query: URLSearchParams } {
  const [path, qs = ""] = href.split("?");
  return { path: path ?? href, query: new URLSearchParams(qs) };
}

function queryMatches(
  childQuery: URLSearchParams,
  currentQuery: URLSearchParams,
): boolean {
  for (const [k, v] of childQuery.entries()) {
    if (currentQuery.get(k) !== v) return false;
  }
  return true;
}

function childMatches(
  pathname: string,
  href: string,
  currentQuery?: URLSearchParams,
): boolean {
  const { path, query } = parseHref(href);
  const pathOk =
    pathname === path || (path !== "/settings" && pathname.startsWith(`${path}/`));
  if (!pathOk) return false;
  if (query.size > 0) {
    return currentQuery ? queryMatches(query, currentQuery) : false;
  }
  return true;
}

// Resolve the active child for the Settings sub-nav so that /settings/foo/bar
// highlights the right tab (picking the longest prefix that isn't /settings).
function activeChildHref(
  pathname: string,
  children: NavChild[],
  currentQuery?: URLSearchParams,
): string | null {
  let best: string | null = null;
  let bestLen = 0;
  for (const child of children) {
    const { path, query } = parseHref(child.href);
    const pathOk =
      pathname === path ||
      (path !== "/settings" && pathname.startsWith(`${path}/`));
    if (!pathOk) continue;

    // If the child has query params, require them to match
    if (query.size > 0 && (!currentQuery || !queryMatches(query, currentQuery))) {
      continue;
    }

    // Prefer children with query params when they match (more specific)
    const len = path.length + (query.size > 0 ? 1 : 0);
    if (len > bestLen) {
      bestLen = len;
      best = child.href;
    }
  }
  // Fall back to /settings only when nothing else matches.
  if (best === null && pathname === "/settings") return "/settings";
  return best;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

const EASE = "cubic-bezier(0.4,0,0.2,1)";

export function AppSidebar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const navSections = useNavSections();
  const { isOpen: uploadModalOpen } = useUploadModal();
  const currentQuery = useMemo(
    () => new URLSearchParams(searchParams?.toString() ?? ""),
    [searchParams],
  );
  const activeHref = uploadModalOpen
    ? "/invoices"
    : findBestMatch(pathname, navSections);

  // Pin state is persisted to localStorage so it survives reloads.
  const [isPinned, setIsPinned] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [expandedItem, setExpandedItem] = useState<string | null>(null);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(PIN_STORAGE_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing once with external persisted state
      if (stored === "true") setIsPinned(true);
    } catch {
      // localStorage unavailable — fall back to default
    }
  }, []);

  const isExpanded = isPinned || isHovered;

  useEffect(() => {
    document.documentElement.style.setProperty(
      "--sidebar-offset",
      isPinned ? "240px" : "70px",
    );
  }, [isPinned]);

  // Auto-expand the item whose children contain the current route, but only
  // while the sidebar itself is expanded. Collapsing the sidebar resets.
  useEffect(() => {
    if (!isExpanded) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- resetting nav state when sidebar collapses
      setExpandedItem(null);
      return;
    }
    // When the upload modal is open, expand the Invoices item so the
    // highlighted Upload child is visible.
    if (uploadModalOpen) {
      setExpandedItem("/invoices");
      return;
    }
    for (const section of navSections) {
      for (const item of section.items) {
        if (!item.children) continue;
        if (item.children.some((child) => childMatches(pathname, child.href, currentQuery))) {
          setExpandedItem(item.href);
          return;
        }
      }
    }
  }, [pathname, isExpanded, navSections, uploadModalOpen, currentQuery]);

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

  return (
    <aside
      className={cn(
        "fixed top-0 left-0 z-40 hidden h-svh flex-col border-r border-[var(--sidebar-border)] bg-[var(--sidebar-bg)] md:flex",
        "transition-[width] duration-200",
        isExpanded ? "w-[240px]" : "w-[70px]",
      )}
      style={{ transitionTimingFunction: EASE }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      aria-label="Main navigation"
    >
      {/* Logo header + pin toggle */}
      <div className="relative flex h-[70px] shrink-0 items-center border-b border-[var(--sidebar-border)]">
        <Link
          href="/home"
          className="absolute left-0 top-1/2 -translate-y-1/2 flex items-center"
          style={{ width: isExpanded ? "auto" : SIDEBAR_WIDTH_COLLAPSED, paddingLeft: isExpanded ? 20 : 0, justifyContent: isExpanded ? "flex-start" : "center" }}
          aria-label="Dashboard home"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.png" alt="Logo" className={`size-[30px] shrink-0 rounded-lg object-contain ${isExpanded ? "mr-1.5" : ""}`} />
          {isExpanded && (
            <span className="flex flex-col leading-none text-[var(--sidebar-text-active)] translate-y-[3px]">
              <span className="text-[11px] font-semibold tracking-wide">INVOICE</span>
              <span className="text-[11px] font-semibold tracking-wide">INTELLIGENCE</span>
            </span>
          )}
        </Link>
        <button
          type="button"
          onClick={togglePin}
          aria-label={isPinned ? "Collapse sidebar" : "Pin sidebar open"}
          aria-pressed={isPinned}
          className={cn(
            "absolute right-3 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-md text-[var(--sidebar-text-muted)] transition-all duration-200 hover:bg-[var(--sidebar-bg-hover)] hover:text-[var(--sidebar-text-active)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/30",
            isExpanded ? "opacity-100" : "pointer-events-none opacity-0",
          )}
          style={{ transitionTimingFunction: EASE }}
          title={isPinned ? "Collapse sidebar" : "Keep sidebar open"}
        >
          <PanelLeft className="h-4 w-4" />
        </button>
      </div>

      {/* Org switcher */}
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
                "border-t border-[var(--sidebar-border)] pt-3",
            )}
          >
            {section.label && (
              <div
                className={cn(
                  "overflow-hidden px-[22px] text-[12px] font-semibold uppercase tracking-wider text-[var(--sidebar-text-muted)]",
                  "transition-[height,opacity] duration-200",
                  isExpanded ? "h-5 opacity-100" : "h-0 opacity-0",
                )}
                style={{ transitionTimingFunction: EASE }}
              >
                {section.label}
              </div>
            )}
            <ul
              className={cn(
                "flex flex-col",
                isExpanded ? "gap-0.5 mt-0.5" : "gap-2",
              )}
            >
              {section.items.map((item) => {
                const active = item.href === activeHref;
                const Icon = item.icon;
                const isItemExpanded = expandedItem === item.href;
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
                      subItems={item.children}
                      isItemExpanded={isItemExpanded}
                      activeChildHref={
                        item.children
                          ? uploadModalOpen && item.href === "/invoices"
                            ? "/upload"
                            : activeChildHref(pathname, item.children, currentQuery)
                          : null
                      }
                      onToggle={() =>
                        setExpandedItem((prev) =>
                          prev === item.href ? null : item.href,
                        )
                      }
                    />
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Footer: active org + theme toggle icon */}
      <div className="shrink-0 border-t border-[var(--sidebar-border)] py-2">
        <ActiveOrgRow isExpanded={isExpanded} />
      </div>
    </aside>
  );
}

function ActiveOrgRow({ isExpanded }: { isExpanded: boolean }) {
  const [orgName, setOrgName] = useState<string | null>(null);
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/memberships", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { activeOrgId: string | null; memberships: { orgId: string; name: string }[] } | null) => {
        if (cancelled || !data) return;
        const active =
          data.memberships.find((m) => m.orgId === data.activeOrgId) ??
          data.memberships[0];
        if (active) setOrgName(active.name);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className={cn("relative", isExpanded ? "h-[32px]" : "h-[40px]")}>
      <div
        className={cn(
          "pointer-events-none absolute left-[15px] top-0 flex items-center justify-center text-[var(--sidebar-text-muted)]",
          isExpanded ? "h-[32px] w-[32px]" : "h-[40px] w-[40px]",
        )}
        title={orgName ?? undefined}
      >
        <Building2 className="h-4 w-4" />
      </div>
      <div
        className={cn(
          "absolute left-[47px] right-[4px] top-0 flex h-[32px] items-center gap-2 transition-opacity duration-200",
          isExpanded ? "opacity-100 delay-75" : "opacity-0 pointer-events-none",
        )}
        style={{ transitionTimingFunction: EASE }}
      >
        <span className="pointer-events-none truncate text-[14px] font-semibold text-[var(--sidebar-text-active)]">
          {orgName ?? ""}
        </span>
        {/* Fixed-size placeholder slot — always a 7x7 box so the DOM tree stays
            identical server vs client. Real theme button mounts after hydration. */}
        <div className="ml-auto mr-2 h-7 w-7">
          {mounted ? <ThemeIconButton /> : null}
        </div>
      </div>
    </div>
  );
}

function ThemeIconButton() {
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const ThemeIcon = isDark ? Sun : Moon;
  const themeLabel = isDark ? "Switch to light mode" : "Switch to dark mode";
  return (
    <button
      type="button"
      onClick={() => setTheme(isDark ? "light" : "dark")}
      aria-label={themeLabel}
      title={themeLabel}
      className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--sidebar-text-muted)] transition-colors duration-150 hover:bg-[var(--sidebar-bg-hover)] hover:text-[var(--sidebar-text-active)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/30"
    >
      <ThemeIcon className="h-4 w-4" />
    </button>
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
  subItems?: NavChild[];
  isItemExpanded?: boolean;
  activeChildHref?: string | null;
  onToggle?: () => void;
}

function NavLink({
  href,
  title,
  icon: Icon,
  badge,
  active,
  disabled,
  isExpanded,
  subItems,
  isItemExpanded = false,
  activeChildHref = null,
  onToggle,
}: NavLinkProps) {
  const hasChildren = Boolean(subItems && subItems.length > 0);
  const shouldShowChildren = isExpanded && isItemExpanded && hasChildren;

  const handleChevronClick = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    onToggle?.();
  };

  const content = (
    <div className={cn("relative", isExpanded ? "h-[32px]" : "h-[40px]")}>
      {/* Active background */}
      <div
        className={cn(
          "absolute left-[15px] top-0 border border-transparent",
          "transition-[width,height,background-color,border-color] duration-200",
          active &&
            "bg-[#f7f7f7] dark:bg-[#1c1c1c] border-[#e6e6e6] dark:border-[#2a2a2a]",
          isExpanded ? "h-[32px] w-[calc(100%-30px)]" : "h-[40px] w-[40px]",
        )}
        style={{ transitionTimingFunction: EASE }}
      />

      {/* Icon */}
      <div
        className={cn(
          "pointer-events-none absolute left-[15px] top-0 flex items-center justify-center",
          isExpanded ? "h-[32px] w-[32px]" : "h-[40px] w-[40px]",
          active
            ? "text-[var(--sidebar-text-active)]"
            : "text-[var(--sidebar-text)] group-hover:text-[var(--sidebar-text-active)]",
          "transition-colors duration-150",
        )}
      >
        <Icon className="h-4 w-4" />
      </div>

      {/* Label + chevron */}
      <div
        className={cn(
          "absolute left-[47px] right-[4px] top-0 flex h-[32px] items-center gap-2",
          "transition-opacity duration-200",
          isExpanded ? "opacity-100 delay-75" : "opacity-0 pointer-events-none",
        )}
        style={{ transitionTimingFunction: EASE }}
      >
        <span
          className={cn(
            "pointer-events-none truncate text-[14px]",
            active
              ? "font-bold text-[var(--sidebar-text-active)]"
              : "font-medium text-[var(--sidebar-text)] group-hover:text-[var(--sidebar-text-active)]",
          )}
        >
          {title}
        </span>
        {badge != null && badge > 0 && (
          <span className="pointer-events-none ml-auto mr-6 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--sidebar-badge-bg)] px-1.5 text-[11px] font-semibold leading-none text-[var(--sidebar-badge-text)]">
            {badge > 99 ? "99+" : badge}
          </span>
        )}
        {hasChildren && badge == null && (
          <button
            type="button"
            onClick={handleChevronClick}
            aria-label={isItemExpanded ? `Collapse ${title}` : `Expand ${title}`}
            aria-expanded={isItemExpanded}
            className={cn(
              "ml-auto mr-3 flex h-8 w-8 items-center justify-center transition-all duration-200",
              "text-[var(--sidebar-text-muted)] hover:text-[var(--sidebar-text-active)]",
              active && "text-[var(--sidebar-text-active)]/70",
              shouldShowChildren && "rotate-180",
            )}
            style={{ transitionTimingFunction: EASE }}
          >
            <ChevronDown className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );

  const wrapper = disabled ? (
    <div className="group block opacity-40" aria-disabled="true">
      {content}
    </div>
  ) : (
    <Link href={href} className="group block">
      {content}
    </Link>
  );

  return (
    <>
      {wrapper}
      {hasChildren && (
        <div
          className={cn(
            "overflow-hidden transition-all duration-300 ease-out",
            shouldShowChildren ? "mt-1 max-h-96" : "max-h-0",
          )}
        >
          {subItems!.map((child, index) => (
            <ChildLink
              key={child.href}
              child={child}
              isActive={child.href === activeChildHref}
              shouldShow={shouldShowChildren}
              index={index}
            />
          ))}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// ChildLink — sub-nav row under an expanded parent
// ---------------------------------------------------------------------------

function ChildLink({
  child,
  isActive,
  shouldShow,
  index,
}: {
  child: NavChild;
  isActive: boolean;
  shouldShow: boolean;
  index: number;
}) {
  const inner = (
    <div
      className={cn(
        "ml-[35px] mr-[15px] flex h-[32px] items-center",
        "border-l border-[var(--sidebar-border)] pl-3",
        "transition-all duration-200 ease-out",
        shouldShow ? "translate-x-0 opacity-100" : "-translate-x-2 opacity-0",
      )}
      style={{
        transitionDelay: shouldShow
          ? `${40 + index * 20}ms`
          : `${index * 20}ms`,
      }}
    >
      <span
        className={cn(
          "overflow-hidden whitespace-nowrap text-xs font-medium transition-colors duration-200",
          isActive
            ? "text-[var(--sidebar-text-active)]"
            : "text-[var(--sidebar-text-muted)] group-hover/child:text-[var(--sidebar-text-active)]",
        )}
      >
        {child.title}
      </span>
    </div>
  );

  if (child.onClick) {
    return (
      <button
        type="button"
        onClick={child.onClick}
        className="block w-full text-left group/child cursor-pointer"
      >
        {inner}
      </button>
    );
  }

  return (
    <Link href={child.href} className="block group/child">
      {inner}
    </Link>
  );
}
