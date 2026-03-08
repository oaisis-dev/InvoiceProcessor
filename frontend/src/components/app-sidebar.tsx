"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  FileText,
  Upload,
  Mail,
  Table2,
  Clock,
  Settings,
  PanelLeftClose,
  FileStack,
  Rocket,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { LucideIcon } from "lucide-react";

interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  disabled?: boolean;
}

const navItems: NavItem[] = [
  { title: "Dashboard", href: "/", icon: LayoutDashboard },
  { title: "Invoices", href: "/invoices", icon: FileText },
  { title: "Upload", href: "/upload", icon: Upload },
  { title: "Email Inbox", href: "/email-inbox", icon: Mail },
  { title: "Sales Hub", href: "/sales-hub", icon: Rocket },
  { title: "Excel Connections", href: "/excel", icon: Table2, disabled: true },
  { title: "History", href: "/history", icon: Clock },
  { title: "Settings", href: "/settings", icon: Settings },
];

function isActiveRoute(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname.startsWith(href);
}

export function AppSidebar() {
  const pathname = usePathname();
  const { toggleSidebar } = useSidebar();

  return (
    <Sidebar className="border-r border-border-glass">
      <SidebarHeader className="h-16 flex-row items-center gap-3 px-4">
        <Link href="/" className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-[12px] bg-[var(--primary)]">
            <FileStack className="h-5 w-5 text-white" />
          </div>
          <span className="text-[16px] font-semibold leading-[24px] text-[var(--text-primary)]">
            Invoice Intelligence
          </span>
        </Link>
      </SidebarHeader>

      <SidebarContent className="px-4 py-4">
        <SidebarGroup className="p-0">
          <SidebarGroupContent>
            <SidebarMenu className="gap-2">
              {navItems.map((item) => {
                const active = isActiveRoute(pathname, item.href);
                const Icon = item.icon;

                if (item.disabled) {
                  return (
                    <SidebarMenuItem key={item.href}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <SidebarMenuButton
                            size="lg"
                            isActive={false}
                            aria-disabled="true"
                            tabIndex={-1}
                            className="pointer-events-auto h-11 cursor-default gap-3 rounded-[12px] px-4 opacity-50 hover:bg-transparent hover:text-[var(--text-secondary)]"
                          >
                            <Icon className="h-5 w-5 shrink-0 text-[var(--text-secondary)]" />
                            <span className="text-[14px] font-medium leading-[20px] tracking-[var(--tracking-normal)] text-[var(--text-secondary)]">
                              {item.title}
                            </span>
                          </SidebarMenuButton>
                        </TooltipTrigger>
                        <TooltipContent side="right">
                          Coming Soon
                        </TooltipContent>
                      </Tooltip>
                    </SidebarMenuItem>
                  );
                }

                return (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton
                      asChild
                      size="lg"
                      isActive={active}
                      className={
                        active
                          ? "h-11 gap-3 rounded-[12px] bg-[var(--primary)] px-4 text-white shadow-[var(--shadow-button)] hover:bg-[var(--primary)] hover:text-white"
                          : "h-11 gap-3 rounded-[12px] px-4 text-[var(--text-secondary)] hover:bg-[var(--primary-10)] hover:text-[var(--text-primary)]"
                      }
                    >
                      <Link href={item.href}>
                        <Icon className="h-5 w-5 shrink-0" />
                        <span className="text-[14px] font-medium leading-[20px] tracking-[var(--tracking-normal)]">
                          {item.title}
                        </span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="px-4 pb-4">
        <button
          type="button"
          onClick={toggleSidebar}
          className="flex h-9 w-full cursor-pointer items-center gap-2 rounded-[12px] bg-white/50 px-4 text-[14px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-white/70"
        >
          <PanelLeftClose className="h-4 w-4 shrink-0" />
          <span>Collapse</span>
        </button>
      </SidebarFooter>
    </Sidebar>
  );
}
