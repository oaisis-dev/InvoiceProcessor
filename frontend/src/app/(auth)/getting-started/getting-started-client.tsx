"use client";

import { useClerk } from "@clerk/nextjs";
import {
  AlertCircle,
  Check,
  Loader2,
  Users,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import type { SubscriptionPlan } from "@/types/database";

type WorkspaceType = "individual" | "organization";

type PendingInvitation = {
  id: string;
  org_id: string;
  organization_name: string;
  organization_slug: string;
  workspace_type: WorkspaceType;
  email: string;
  role: "admin" | "manager";
  expires_at: string;
  invited_by_label: string | null;
};

type OnboardingStatusResponse =
  | {
      provisioned: true;
      orgId: string;
      role: string;
    }
  | {
      provisioned: false;
      email: string;
      displayName: string;
      suggestedIndividualWorkspaceName: string;
      suggestedOrganizationWorkspaceName: string;
      pendingInvitations: PendingInvitation[];
      highlightedInvitationId: string | null;
      inviteLookupError: string | null;
    };

type PageStatus = "loading" | "ready" | "submitting" | "error";

const ROLE_LABEL: Record<PendingInvitation["role"], string> = {
  admin: "Owner",
  manager: "Manager",
};

function formatExpiry(expiresAt: string) {
  return new Date(expiresAt).toLocaleString();
}

function formatPrice(cents: number): string {
  if (cents === 0) return "Free";
  return `$${(cents / 100).toFixed(0)}/mo`;
}

export function GettingStartedClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session } = useClerk();
  const [pageStatus, setPageStatus] = useState<PageStatus>("loading");
  const [tab, setTab] = useState<"individual" | "teams">("individual");
  const [workspaceName, setWorkspaceName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [pendingInvitations, setPendingInvitations] = useState<PendingInvitation[]>([]);
  const [highlightedInvitationId, setHighlightedInvitationId] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Record<WorkspaceType, string>>({
    individual: "",
    organization: "",
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Plan selection state
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [plansError, setPlansError] = useState(false);

  const workspaceType: WorkspaceType = tab === "individual" ? "individual" : "organization";

  const filteredPlans = useMemo(
    () => plans.filter((p) => p.workspace_type === (tab === "individual" ? "individual" : "organization")),
    [plans, tab]
  );

  const selectedPlan = useMemo(
    () => plans.find((p) => p.id === selectedPlanId) ?? null,
    [plans, selectedPlanId]
  );

  const isPaidPlan = selectedPlan !== null && selectedPlan.price_cents > 0 && !!selectedPlan.payment_price_id;
  const isEnterprisePlan = selectedPlan?.tier === "enterprise";

  const helperText = useMemo(() => {
    return tab === "individual"
      ? "You can rename this later in settings. A default location will be created automatically."
      : "Choose the name your team should see across invoices, rules, and future member invitations.";
  }, [tab]);

  const buttonLabel = useMemo(() => {
    if (isEnterprisePlan) return "Contact Us";
    if (isPaidPlan) return "Continue to payment";
    return "Continue to invoices";
  }, [isPaidPlan, isEnterprisePlan]);

  // Auto-select free plan when tab changes
  const autoSelectFreePlan = useCallback(
    (tabPlans: SubscriptionPlan[]) => {
      const freePlan = tabPlans.find((p) => p.price_cents === 0 && p.tier !== "enterprise");
      setSelectedPlanId(freePlan?.id ?? tabPlans[0]?.id ?? null);
    },
    []
  );

  // Fetch plans on mount; auto-select plan from URL param if present
  const planParam = searchParams.get("plan");
  useEffect(() => {
    fetch("/api/billing/plans")
      .then((res) => {
        if (!res.ok) throw new Error("Failed to fetch plans");
        return res.json();
      })
      .then((data) => {
        const fetchedPlans: SubscriptionPlan[] = data.plans ?? [];
        setPlans(fetchedPlans);
        // If a plan ID was passed via URL (e.g. from landing page), pre-select it
        if (planParam) {
          const matchedPlan = fetchedPlans.find((p) => p.id === planParam);
          if (matchedPlan) {
            setSelectedPlanId(matchedPlan.id);
            // Switch to the correct tab based on the plan's workspace type
            const wsTab = matchedPlan.workspace_type === "organization" ? "teams" : "individual";
            if (wsTab !== tab) {
              setTab(wsTab as "individual" | "teams");
            }
            return;
          }
        }
        const individualPlans = fetchedPlans.filter((p) => p.workspace_type === "individual");
        autoSelectFreePlan(individualPlans);
      })
      .catch(() => {
        setPlansError(true);
      });
  }, [autoSelectFreePlan, planParam]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadStatus = useCallback(async () => {
    try {
      setPageStatus("loading");
      setErrorMessage(null);

      // Handle Stripe checkout return
      const checkoutStatus = searchParams.get("checkout");
      if (checkoutStatus === "success") {
        sessionStorage.removeItem("checkout_pending");
        await session?.reload();
        router.replace("/invoices");
        return;
      }
      if (checkoutStatus === "canceled") {
        sessionStorage.removeItem("checkout_pending");
        await session?.reload();
        router.replace("/settings/billing");
        return;
      }

      const inviteToken = searchParams.get("invite");
      const url = inviteToken
        ? `/api/auth/status?invite=${encodeURIComponent(inviteToken)}`
        : "/api/auth/status";
      const res = await fetch(url, { method: "GET" });
      const body = (await res.json()) as OnboardingStatusResponse | {
        error?: { message?: string };
      };

      if (!res.ok) {
        const errorBody = body as { error?: { message?: string } };
        throw new Error(
          errorBody.error?.message ?? "Failed to load onboarding state."
        );
      }

      if ("provisioned" in body && body.provisioned) {
        const hadPendingCheckout = sessionStorage.getItem("checkout_pending");
        sessionStorage.removeItem("checkout_pending");
        await session?.reload();
        // If user came back from Stripe without completing payment,
        // send them to billing settings so they can see their free plan and retry upgrade
        if (hadPendingCheckout) {
          router.replace("/settings/billing");
        } else {
          router.replace("/invoices");
        }
        return;
      }

      if (!("provisioned" in body) || body.provisioned) {
        throw new Error("Unexpected onboarding status response.");
      }

      setDisplayName(body.displayName);
      setEmail(body.email);
      setSuggestions({
        individual: body.suggestedIndividualWorkspaceName,
        organization: body.suggestedOrganizationWorkspaceName,
      });
      setTab("individual");
      setWorkspaceName(body.suggestedIndividualWorkspaceName);
      setPendingInvitations(body.pendingInvitations);
      setHighlightedInvitationId(body.highlightedInvitationId);
      setErrorMessage(body.inviteLookupError);
      setPageStatus("ready");
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Something went wrong while loading onboarding."
      );
      setPageStatus("error");
    }
  }, [router, searchParams, session]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleTabChange = (nextTab: "individual" | "teams") => {
    setTab(nextTab);
    const wsType = nextTab === "individual" ? "individual" : "organization";
    setWorkspaceName(suggestions[wsType] || "");
    const tabPlans = plans.filter((p) => p.workspace_type === wsType);
    autoSelectFreePlan(tabPlans);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (isEnterprisePlan) {
      window.location.href = "/#pricing";
      return;
    }

    if (!workspaceName.trim()) {
      setErrorMessage("Please enter a workspace name to continue.");
      setPageStatus("error");
      return;
    }

    try {
      setPageStatus("submitting");
      setErrorMessage(null);

      const res = await fetch("/api/auth/onboarding", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          workspaceType,
          workspaceName,
          planId: selectedPlanId,
        }),
      });

      const body = (await res.json()) as
        | { provisioned: true; checkoutUrl?: string }
        | { error?: { message?: string } };

      if (!res.ok) {
        const errorBody = body as { error?: { message?: string } };
        throw new Error(errorBody.error?.message ?? "Failed to create workspace.");
      }

      // For paid plans, redirect to Stripe Checkout
      if ("checkoutUrl" in body && body.checkoutUrl) {
        sessionStorage.setItem("checkout_pending", "true");
        window.location.href = body.checkoutUrl;
        return;
      }

      await session?.reload();
      router.replace("/invoices");
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Failed to create workspace."
      );
      setPageStatus("ready");
    }
  };

  const handleClaimInvitation = useCallback(
    async (invitationId: string) => {
      try {
        setPageStatus("submitting");
        setErrorMessage(null);

        const res = await fetch("/api/auth/invitations/claim", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ invitationId }),
        });

        const body = (await res.json()) as
          | { provisioned: true }
          | { error?: { message?: string } };

        if (!res.ok) {
          const errorBody = body as { error?: { message?: string } };
          throw new Error(errorBody.error?.message ?? "Failed to join workspace.");
        }

        await session?.reload();
        router.replace("/invoices");
      } catch (error) {
        setErrorMessage(
          error instanceof Error ? error.message : "Failed to join workspace."
        );
        setPageStatus("ready");
      }
    },
    [router, session]
  );

  const handleDeclineInvitation = useCallback(
    async (invitationId: string) => {
      try {
        setPageStatus("submitting");
        setErrorMessage(null);

        const res = await fetch("/api/auth/invitations/decline", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ invitationId }),
        });

        const body = (await res.json()) as
          | { invitation: PendingInvitation }
          | { error?: { message?: string } };

        if (!res.ok) {
          const errorBody = body as { error?: { message?: string } };
          throw new Error(errorBody.error?.message ?? "Failed to decline invitation.");
        }

        setPendingInvitations((prev) =>
          prev.filter((invitation) => invitation.id !== invitationId)
        );
        setHighlightedInvitationId((prev) =>
          prev === invitationId ? null : prev
        );
        setErrorMessage(null);
        setPageStatus("ready");
      } catch (error) {
        setErrorMessage(
          error instanceof Error ? error.message : "Failed to decline invitation."
        );
        setPageStatus("ready");
      }
    },
    []
  );

  if (pageStatus === "loading") {
    return (
      <div className="flex w-[440px] flex-col items-center gap-4 rounded-xl border border-[var(--border-input)] bg-white p-8 text-center shadow-sm">
        <Loader2 className="size-10 animate-spin text-[var(--primary)]" />
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">
          Loading your setup
        </h2>
        <p className="text-sm text-[var(--text-secondary)]">
          Checking your workspace status and preparing onboarding.
        </p>
      </div>
    );
  }

  const hasPendingInvitations = pendingInvitations.length > 0;

  if (hasPendingInvitations) {
    return (
      <div className="w-full max-w-[780px] rounded-[28px] border border-[var(--border-input)] bg-white/95 p-8 shadow-[0_20px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="mb-8 space-y-2">
          <p className="text-sm font-medium text-[var(--primary)]">
            Pending invitation
          </p>
          <h1 className="text-3xl font-semibold tracking-tight text-[var(--text-primary)]">
            Join an organization
          </h1>
          <p className="max-w-2xl text-sm text-[var(--text-secondary)]">
            Signed in as <span className="font-medium text-[var(--text-primary)]">{email}</span>.
            You have pending organization invitations, so we&apos;ll join you to an existing workspace before allowing a personal setup.
          </p>
        </div>

        {errorMessage ? (
          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        <div className="space-y-4">
          {pendingInvitations.map((invitation) => {
            const highlighted = invitation.id === highlightedInvitationId;

            return (
              <div
                key={invitation.id}
                className={`rounded-3xl border p-5 transition ${
                  highlighted
                    ? "border-[var(--primary)] bg-[var(--primary-05)] shadow-[0_12px_40px_rgba(37,99,235,0.08)]"
                    : "border-[var(--border-input)] bg-white"
                }`}
              >
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center gap-3">
                      <div className="flex size-11 items-center justify-center rounded-2xl bg-[var(--primary)]/10 text-[var(--primary)]">
                        <Users className="size-5" />
                      </div>
                      <div>
                        <p className="text-base font-semibold text-[var(--text-primary)]">
                          {invitation.organization_name}
                        </p>
                        <p className="text-xs uppercase tracking-[0.18em] text-[var(--text-secondary)]">
                          {ROLE_LABEL[invitation.role]} invitation
                        </p>
                      </div>
                    </div>
                    <div className="space-y-1 text-sm text-[var(--text-secondary)]">
                      <p>
                        Invited by{" "}
                        <span className="font-medium text-[var(--text-primary)]">
                          {invitation.invited_by_label ?? "an organization owner"}
                        </span>
                      </p>
                      <p>
                        Expires{" "}
                        <span className="font-medium text-[var(--text-primary)]">
                          {formatExpiry(invitation.expires_at)}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 sm:min-w-[180px]">
                    <button
                      type="button"
                      disabled={pageStatus === "submitting"}
                      onClick={() => void handleClaimInvitation(invitation.id)}
                      className="inline-flex min-w-[180px] items-center justify-center gap-2 rounded-2xl bg-[var(--primary)] px-5 py-3 text-sm font-medium text-white transition hover:bg-[var(--primary)]/90 disabled:cursor-not-allowed disabled:opacity-70"
                    >
                      {pageStatus === "submitting" ? (
                        <>
                          <Loader2 className="size-4 animate-spin" />
                          Joining workspace
                        </>
                      ) : (
                        "Join workspace"
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={pageStatus === "submitting"}
                      onClick={() => void handleDeclineInvitation(invitation.id)}
                      className="inline-flex min-w-[180px] items-center justify-center gap-2 rounded-2xl border border-[var(--border-input)] bg-white px-5 py-3 text-sm font-medium text-[var(--text-primary)] transition hover:border-[var(--primary)]/35 disabled:cursor-not-allowed disabled:opacity-70"
                    >
                      Decline invite
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-[780px] rounded-[28px] border border-[var(--border-input)] bg-white/95 p-8 shadow-[0_20px_80px_rgba(15,23,42,0.08)] backdrop-blur">
      <div className="mb-8 space-y-2">
        <p className="text-sm font-medium text-[var(--primary)]">
          First-time setup
        </p>
        <h1 className="text-3xl font-semibold tracking-tight text-[var(--text-primary)]">
          Choose your plan
        </h1>
        <p className="max-w-2xl text-sm text-[var(--text-secondary)]">
          Signed in as <span className="font-medium text-[var(--text-primary)]">{email}</span>.
          Select a plan to get started with Invoice Intelligence.
        </p>
      </div>

      {errorMessage ? (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      <form className="space-y-8" onSubmit={handleSubmit}>
        {/* Tab switcher */}
        {!plansError && (
          <div className="flex justify-center">
            <div className="inline-flex rounded-2xl border border-[var(--border-input)] p-1">
              <button
                type="button"
                onClick={() => handleTabChange("individual")}
                className={`rounded-xl px-5 py-2.5 text-sm font-medium transition-colors ${
                  tab === "individual"
                    ? "bg-[var(--primary)] text-white"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                For Individuals
              </button>
              <button
                type="button"
                onClick={() => handleTabChange("teams")}
                className={`rounded-xl px-5 py-2.5 text-sm font-medium transition-colors ${
                  tab === "teams"
                    ? "bg-[var(--primary)] text-white"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                For Teams
              </button>
            </div>
          </div>
        )}

        {/* Plan cards */}
        {!plansError && filteredPlans.length > 0 && (
          <div className={`grid gap-4 ${filteredPlans.length >= 3 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
            {filteredPlans.map((plan) => {
              const isSelected = plan.id === selectedPlanId;
              const isEnterprise = plan.tier === "enterprise";

              return (
                <button
                  key={plan.id}
                  type="button"
                  onClick={() => {
                    if (!isEnterprise) {
                      setSelectedPlanId(plan.id);
                    }
                  }}
                  className={`relative rounded-3xl border p-5 text-left transition ${
                    isSelected
                      ? "border-[var(--primary)] bg-[var(--primary-05)] shadow-[0_12px_40px_rgba(37,99,235,0.08)]"
                      : "border-[var(--border-input)] bg-white hover:border-[var(--primary)]/35"
                  } ${isEnterprise ? "cursor-default" : ""}`}
                >
                  {/* Selected indicator */}
                  {isSelected && (
                    <div className="absolute right-4 top-4 flex size-6 items-center justify-center rounded-full bg-[var(--primary)] text-white">
                      <Check className="size-3.5" />
                    </div>
                  )}

                  <div className="mb-3">
                    <p className="text-base font-semibold text-[var(--text-primary)]">
                      {plan.display_name}
                    </p>
                    <p className="text-2xl font-bold text-[var(--text-primary)]">
                      {isEnterprise ? "Custom" : formatPrice(plan.price_cents)}
                    </p>
                  </div>

                  <ul className="space-y-1.5 text-sm text-[var(--text-secondary)]">
                    <li>{plan.monthly_invoice_limit === -1 ? "Unlimited" : plan.monthly_invoice_limit} invoices/mo</li>
                    <li>{plan.max_users === -1 ? "Unlimited" : plan.max_users} user{plan.max_users !== 1 ? "s" : ""}</li>
                    {(plan.features as string[]).map((feature, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <span className="text-[var(--primary)] mt-0.5 text-xs">&#10003;</span>
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>

                  {isEnterprise && (
                    <p className="mt-3 text-xs text-[var(--text-secondary)]">
                      Contact us for a custom quote
                    </p>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Fallback: no plans or error — show simple workspace type cards (graceful degradation) */}
        {(plansError || plans.length === 0) && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
            Could not load plans. You will be assigned the free plan by default.
          </div>
        )}

        {/* Workspace name */}
        <div className="space-y-3">
          <label
            htmlFor="workspace-name"
            className="text-sm font-medium text-[var(--text-primary)]"
          >
            {tab === "individual" ? "Personal workspace name" : "Organization name"}
          </label>
          <input
            id="workspace-name"
            value={workspaceName}
            onChange={(event) => setWorkspaceName(event.target.value)}
            placeholder={
              tab === "individual"
                ? `${displayName}'s Workspace`
                : "Acme Hospitality"
            }
            className="h-12 w-full rounded-2xl border border-[var(--border-input)] bg-[var(--bg-input)] px-4 text-base text-[var(--text-primary)] outline-none transition focus:border-[var(--primary)] focus:ring-4 focus:ring-[var(--primary)]/10"
          />
          <p className="text-sm text-[var(--text-secondary)]">{helperText}</p>
        </div>

        <div className="flex flex-col gap-4 rounded-3xl border border-[var(--border-input)] bg-[var(--bg-page)]/70 px-5 py-4 text-sm text-[var(--text-secondary)]">
          <p>
            A default location named <span className="font-medium text-[var(--text-primary)]">Main</span> will be created automatically for this workspace.
          </p>
          <p>
            Email inbox connection stays at that location level so future multi-location expansion will still fit the same model.
          </p>
        </div>

        <div className="flex items-center justify-between gap-4">
          <p className="text-sm text-[var(--text-secondary)]">
            {isPaidPlan
              ? "You will be redirected to a secure payment page."
              : "You can review and rename your workspace later in settings."}
          </p>
          <button
            type="submit"
            disabled={pageStatus === "submitting" || isEnterprisePlan}
            className="inline-flex min-w-[180px] items-center justify-center gap-2 rounded-2xl bg-[var(--primary)] px-5 py-3 text-sm font-medium text-white transition hover:bg-[var(--primary)]/90 disabled:cursor-not-allowed disabled:opacity-70"
          >
            {pageStatus === "submitting" ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                {isPaidPlan ? "Setting up payment" : "Creating workspace"}
              </>
            ) : (
              buttonLabel
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
