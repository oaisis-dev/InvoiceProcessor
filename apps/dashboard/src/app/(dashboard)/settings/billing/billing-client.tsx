"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowUpRight, ExternalLink, FileText, Users } from "lucide-react";
import { toast } from "@/lib/toast";

import { useSubscription } from "@/components/subscription/subscription-provider";
import { useUpgradeCheckout } from "@/hooks/use-upgrade-checkout";
import { UsageMeter } from "@/components/subscription/usage-meter";
import { ConvertWorkspaceDialog } from "@/components/subscription/convert-workspace-dialog";
import {
  SettingsCard,
  SettingsCardContent,
  SettingsCardDescription,
  SettingsCardFooter,
  SettingsCardHeader,
  SettingsCardTitle,
} from "@/components/settings/settings-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export function BillingClient() {
  const { usage, plan, loading, refresh } = useSubscription();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [portalLoading, setPortalLoading] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);
  const { startUpgrade, loading: upgradeLoading } = useUpgradeCheckout();

  useEffect(() => {
    const checkout = searchParams.get("checkout");
    if (checkout !== "success" && checkout !== "canceled") return;

    if (checkout === "success") {
      toast.success(
        "Payment complete — welcome aboard! Your plan is updating, this may take a few seconds.",
      );
      // Stripe webhook updates the plan/usage asynchronously; refresh now and
      // again shortly so the card reflects the new plan once the webhook fires.
      refresh();
      const retry = setTimeout(() => {
        refresh();
      }, 3000);
      router.replace("/settings/billing");
      return () => clearTimeout(retry);
    }

    toast.info("Checkout canceled — no charge was made.");
    router.replace("/settings/billing");
  }, [searchParams, router, refresh]);

  async function openPortal() {
    setPortalLoading(true);
    try {
      const res = await fetch("/api/billing/portal", { method: "POST" });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error?.message ?? "Failed to open billing portal");
      }
      const { url } = await res.json();
      window.location.href = url;
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to open billing portal",
      );
      setPortalLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <SettingsCard>
          <SettingsCardHeader>
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-64" />
          </SettingsCardHeader>
          <SettingsCardContent>
            <div className="grid gap-4 sm:grid-cols-2">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          </SettingsCardContent>
        </SettingsCard>
      </div>
    );
  }

  const isFreePlan = !plan || plan.tier === "free";
  const isPaid = plan && plan.tier !== "free" && plan.tier !== "enterprise";
  const isEnterprise = plan?.tier === "enterprise";
  const isIndividual = usage?.workspaceType === "individual";
  const isPastDue = usage?.subscriptionStatus === "past_due";
  const gracePeriodEnd = usage?.gracePeriodEnd
    ? new Date(usage.gracePeriodEnd)
    : null;
  const isGracePeriodExpired =
    gracePeriodEnd && gracePeriodEnd <= new Date();

  return (
    <div className="space-y-6">
      {isPastDue && (
        <SettingsCard destructive>
          <SettingsCardHeader>
            <SettingsCardTitle className="text-red-700 dark:text-red-400">
              Payment overdue
            </SettingsCardTitle>
            <SettingsCardDescription>
              {isGracePeriodExpired
                ? "Your grace period has expired. Uploads are blocked until payment is resolved."
                : `Your payment is past due. Please update your payment method before ${gracePeriodEnd?.toLocaleDateString()}.`}
            </SettingsCardDescription>
          </SettingsCardHeader>
          {isPaid && (
            <SettingsCardFooter>
              <span />
              <Button
                size="sm"
                variant="destructive"
                onClick={openPortal}
                disabled={portalLoading}
                className="h-8"
              >
                {portalLoading ? "Opening…" : "Update payment method"}
              </Button>
            </SettingsCardFooter>
          )}
        </SettingsCard>
      )}

      <SettingsCard>
        <SettingsCardHeader>
          <div className="flex items-center justify-between">
            <SettingsCardTitle>Current plan</SettingsCardTitle>
            {plan && (
              <Badge variant={isFreePlan ? "secondary" : "default"}>
                {plan.display_name}
              </Badge>
            )}
          </div>
          <SettingsCardDescription>
            Your active plan and this month&rsquo;s usage.
          </SettingsCardDescription>
        </SettingsCardHeader>
        <SettingsCardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1 border border-[var(--dashboard-hairline)]/60 p-4">
              <div className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                <FileText className="size-4" />
                Invoice quota
              </div>
              <p className="text-2xl font-semibold text-[var(--text-primary)]">
                {usage?.monthlyInvoiceCount ?? 0}{" "}
                <span className="text-sm font-normal text-[var(--text-secondary)]">
                  / {usage?.monthlyInvoiceLimit ?? 0} per month
                </span>
              </p>
            </div>
            <div className="space-y-1 border border-[var(--dashboard-hairline)]/60 p-4">
              <div className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                <Users className="size-4" />
                Team members
              </div>
              <p className="text-2xl font-semibold text-[var(--text-primary)]">
                {usage?.activeUserCount ?? 0}{" "}
                <span className="text-sm font-normal text-[var(--text-secondary)]">
                  / {usage?.maxUsers ?? 0} seats
                </span>
              </p>
            </div>
          </div>

          {usage && <UsageMeter />}

          {isEnterprise && (
            <p className="text-sm text-[var(--text-secondary)]">
              Enterprise plan with custom limits. Contact support for changes.
            </p>
          )}
        </SettingsCardContent>
        <SettingsCardFooter>
          <span>
            {plan && plan.price_cents > 0
              ? `$${(plan.price_cents / 100).toFixed(0)}/month`
              : "No active subscription."}
          </span>
          <div className="flex gap-2">
            {isFreePlan && (
              <Button
                size="sm"
                onClick={startUpgrade}
                disabled={upgradeLoading}
                className="h-8 bg-[var(--primary)] text-white hover:bg-[var(--primary)]/90"
              >
                <ArrowUpRight className="size-4" />
                {upgradeLoading ? "Redirecting…" : "Upgrade"}
              </Button>
            )}
            {isPaid && (
              <Button
                size="sm"
                onClick={openPortal}
                disabled={portalLoading}
                className="h-8"
                variant="outline"
              >
                <ExternalLink className="size-4" />
                {portalLoading ? "Opening…" : "Manage billing"}
              </Button>
            )}
            {isIndividual && (
              <Button
                size="sm"
                variant="outline"
                className="h-8"
                onClick={() => setConvertOpen(true)}
              >
                Convert to organization
              </Button>
            )}
          </div>
        </SettingsCardFooter>
      </SettingsCard>

      {plan && plan.features.length > 0 && (
        <SettingsCard>
          <SettingsCardHeader>
            <SettingsCardTitle>Plan features</SettingsCardTitle>
            <SettingsCardDescription>
              What&rsquo;s included in your {plan.display_name} plan.
            </SettingsCardDescription>
          </SettingsCardHeader>
          <SettingsCardContent>
            <ul className="grid gap-2 sm:grid-cols-2">
              {plan.features.map((feature) => (
                <li
                  key={feature}
                  className="flex items-center gap-2 text-sm text-[var(--text-secondary)]"
                >
                  <span className="size-1.5 shrink-0 rounded-full bg-[var(--primary)]" />
                  {feature}
                </li>
              ))}
            </ul>
          </SettingsCardContent>
        </SettingsCard>
      )}

      <ConvertWorkspaceDialog
        open={convertOpen}
        onOpenChange={(open) => {
          setConvertOpen(open);
          if (!open) refresh();
        }}
      />
    </div>
  );
}
