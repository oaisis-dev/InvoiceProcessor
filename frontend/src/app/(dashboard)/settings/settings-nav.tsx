"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Settings2, FileText, Bell, Shield } from "lucide-react";
import { cn } from "@/lib/utils";
import { GlassCard } from "@/components/ui/glass-card";

const NAV_ITEMS = [
  { label: "General", href: "/settings", icon: Settings2 },
  { label: "Vendor Rules", href: "/settings/vendor-rules", icon: FileText },
  { label: "Notifications", href: "/settings/notifications", icon: Bell },
  { label: "Security", href: "/settings/security", icon: Shield },
] as const;

export function SettingsNav() {
  const pathname = usePathname();

  return (
    <GlassCard className="p-[17px]">
      <nav className="flex flex-col gap-2" aria-label="Settings navigation">
        {NAV_ITEMS.map(({ label, href, icon: Icon }) => {
          const isActive = pathname === href;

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
