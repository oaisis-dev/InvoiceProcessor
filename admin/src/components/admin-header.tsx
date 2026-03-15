"use client";

import { UserButton } from "@clerk/nextjs";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";

export function AdminHeader() {
  return (
    <header className="flex h-16 shrink-0 items-center gap-2 border-b border-border-glass bg-[var(--bg-header)] px-4 backdrop-blur-md">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mr-2 !h-4" />
      <div className="flex flex-1 items-center justify-between">
        <span className="text-sm font-medium text-[var(--text-secondary)]">
          OAISIS Platform Administration
        </span>
        <UserButton afterSignOutUrl="/sign-in" />
      </div>
    </header>
  );
}
