"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Settings2, FileText, Mail, Bell, Shield, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { GlassCard } from "@/components/ui/glass-card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  disabled?: boolean;
};

const NAV_ITEMS: NavItem[] = [
  { label: "General", href: "/settings", icon: Settings2 },
  { label: "Members", href: "/settings/members", icon: Users },
  { label: "Vendor Rules", href: "/settings/vendor-rules", icon: FileText },
  { label: "Email Intake", href: "/settings/email-accounts", icon: Mail },
  {
    label: "Notifications",
    href: "/settings/notifications",
    icon: Bell,
    disabled: true,
  },
  { label: "Security", href: "/settings/security", icon: Shield, disabled: true },
];

export function SettingsNav() {
  const pathname = usePathname();

  return (
    <GlassCard className="p-[17px]">
      <nav className="flex flex-col gap-2" aria-label="Settings navigation">
        {NAV_ITEMS.map(({ label, href, icon: Icon, disabled }) => {
          const isActive = pathname === href;

          if (disabled) {
            return (
              <Tooltip key={href}>
                <TooltipTrigger asChild>
                  <span
                    aria-disabled="true"
                    className="flex items-center gap-3 h-11 px-3 rounded-[var(--radius-md)] text-sm font-medium text-[var(--text-secondary)]/70 cursor-not-allowed"
                  >
                    <Icon className="size-5 shrink-0" />
                    {label}
                  </span>
                </TooltipTrigger>
                <TooltipContent>Coming soon.</TooltipContent>
              </Tooltip>
            );
          }

          return (
            <Link
              key={href}
              href={href}
              data-active={isActive ? "true" : "false"}
              className={cn(
                "flex items-center gap-3 h-11 px-3 rounded-[var(--radius-md)] text-sm font-medium transition-colors cursor-pointer",
                isActive
                  ? "bg-[var(--primary)] text-white shadow-[var(--shadow-button)]"
                  : "text-[var(--text-secondary)] hover:bg-black/5"
              )}
            >
              <Icon className="size-5 shrink-0" />
              {label}
            </Link>
          );
        })}
      </nav>
    </GlassCard>
  );
}
