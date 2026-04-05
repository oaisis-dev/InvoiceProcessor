"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronsUpDown, Building2, Loader2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { UserRole, WorkspaceType } from "@/types/database";

type Membership = {
  orgId: string;
  role: UserRole;
  name: string;
  slug: string;
  workspaceType: WorkspaceType;
  logoUrl: string | null;
  isActive: boolean;
};

type MembershipsResponse = {
  activeOrgId: string | null;
  memberships: Membership[];
};

const EASE = "cubic-bezier(0.4,0,0.2,1)";

export function OrgSwitcher({ isExpanded = true }: { isExpanded?: boolean }) {
  const router = useRouter();
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [switching, setSwitching] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/memberships", { cache: "no-store" });
      if (!res.ok) {
        setLoading(false);
        return;
      }
      const data = (await res.json()) as MembershipsResponse;
      setMemberships(data.memberships);
      setActiveOrgId(data.activeOrgId);
    } catch {
      // silent — switcher hides itself when no data
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSwitch = async (orgId: string) => {
    if (orgId === activeOrgId) return;
    setSwitching(orgId);
    try {
      const res = await fetch("/api/auth/switch-org", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orgId }),
      });
      if (!res.ok) {
        setSwitching(null);
        return;
      }
      // Hard reload so server components re-read the new active org.
      router.refresh();
      // Full navigation to home to reset any client-side org-scoped caches.
      window.location.assign("/home");
    } catch {
      setSwitching(null);
    }
  };

  if (loading) {
    return (
      <div className="px-[15px] py-2">
        <div className="h-10 w-10 animate-pulse rounded-md bg-[var(--sidebar-bg-hover)]/50" />
      </div>
    );
  }

  // Hide the switcher if the user only has one org — nothing to switch to.
  if (memberships.length <= 1) {
    return null;
  }

  const activeOrg =
    memberships.find((m) => m.orgId === activeOrgId) ?? memberships[0];

  return (
    <div className="relative h-12 shrink-0 pt-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="group absolute left-[15px] top-1 flex h-10 items-center overflow-hidden rounded-md border border-[var(--sidebar-border)] bg-[var(--sidebar-bg-hover)]/40 text-left text-[13px] text-[var(--sidebar-text)] transition-[width] duration-200 hover:bg-[var(--sidebar-bg-hover)] hover:text-[var(--sidebar-text-active)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/30"
            style={{
              transitionTimingFunction: EASE,
              width: isExpanded ? "calc(240px - 30px)" : "40px",
            }}
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center">
              <Building2 className="h-4 w-4 opacity-70" />
            </span>
            <span
              className="flex-1 truncate pr-2 font-medium transition-opacity duration-200"
              style={{
                transitionTimingFunction: EASE,
                opacity: isExpanded ? 1 : 0,
                transitionDelay: isExpanded ? "75ms" : "0ms",
              }}
            >
              {activeOrg?.name ?? "Select organization"}
            </span>
            <ChevronsUpDown
              className="mr-2 h-3.5 w-3.5 shrink-0 opacity-60 transition-opacity duration-200"
              style={{
                opacity: isExpanded ? 0.6 : 0,
              }}
            />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-[240px] border-[var(--sidebar-border)] bg-[var(--sidebar-bg)]/95 backdrop-blur-xl"
        >
          <div className="px-2 py-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--sidebar-text-muted)]">
            Organizations
          </div>
          <DropdownMenuSeparator />
          {memberships.map((m) => {
            const isActive = m.orgId === activeOrgId;
            const isSwitching = switching === m.orgId;
            return (
              <DropdownMenuItem
                key={m.orgId}
                onSelect={(e) => {
                  e.preventDefault();
                  void handleSwitch(m.orgId);
                }}
                className="flex cursor-pointer items-center gap-2 px-2 py-2 text-[13px]"
              >
                <Building2 className="h-4 w-4 shrink-0 opacity-70" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{m.name}</span>
                  <span className="truncate text-[11px] capitalize text-[var(--sidebar-text-muted)]">
                    {m.role}
                  </span>
                </div>
                {isSwitching ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin opacity-60" />
                ) : isActive ? (
                  <Check className="h-4 w-4 shrink-0 text-[var(--primary)]" />
                ) : null}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
