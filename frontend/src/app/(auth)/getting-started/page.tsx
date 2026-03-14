"use client";

import { useClerk } from "@clerk/nextjs";
import {
  AlertCircle,
  Building2,
  Loader2,
  UserRound,
  Users,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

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

const OPTION_COPY: Record<
  WorkspaceType,
  { title: string; description: string; icon: typeof UserRound }
> = {
  individual: {
    title: "Individual",
    description: "A personal workspace with one default location created automatically.",
    icon: UserRound,
  },
  organization: {
    title: "Organization",
    description: "A shared workspace with one default location ready for future team setup.",
    icon: Building2,
  },
};

const ROLE_LABEL: Record<PendingInvitation["role"], string> = {
  admin: "Owner",
  manager: "Manager",
};

function formatExpiry(expiresAt: string) {
  return new Date(expiresAt).toLocaleString();
}

export default function GettingStartedPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session } = useClerk();
  const [pageStatus, setPageStatus] = useState<PageStatus>("loading");
  const [workspaceType, setWorkspaceType] = useState<WorkspaceType>("individual");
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

  const helperText = useMemo(() => {
    return workspaceType === "individual"
      ? "You can rename this later in settings. A default location will be created automatically."
      : "Choose the name your team should see across invoices, rules, and future member invitations.";
  }, [workspaceType]);

  const loadStatus = useCallback(async () => {
    try {
      setPageStatus("loading");
      setErrorMessage(null);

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
        await session?.reload();
        router.replace("/invoices");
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
      setWorkspaceType("individual");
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

  const handleTypeChange = (nextType: WorkspaceType) => {
    setWorkspaceType(nextType);
    setWorkspaceName(suggestions[nextType] || "");
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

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
        }),
      });

      const body = (await res.json()) as
        | { provisioned: true }
        | { error?: { message?: string } };

      if (!res.ok) {
        const errorBody = body as { error?: { message?: string } };
        throw new Error(errorBody.error?.message ?? "Failed to create workspace.");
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
        void loadStatus();
      }
    },
    [loadStatus, router, session]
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
          Create your workspace
        </h1>
        <p className="max-w-2xl text-sm text-[var(--text-secondary)]">
          Signed in as <span className="font-medium text-[var(--text-primary)]">{email}</span>.
          Choose how you want Invoice Intelligence to set up your default workspace and location.
        </p>
      </div>

      {errorMessage ? (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      <form className="space-y-8" onSubmit={handleSubmit}>
        <div className="grid gap-4 md:grid-cols-2">
          {(["individual", "organization"] as WorkspaceType[]).map((option) => {
            const config = OPTION_COPY[option];
            const Icon = config.icon;
            const selected = option === workspaceType;

            return (
              <button
                key={option}
                type="button"
                onClick={() => handleTypeChange(option)}
                className={`rounded-3xl border p-5 text-left transition ${
                  selected
                    ? "border-[var(--primary)] bg-[var(--primary-05)] shadow-[0_12px_40px_rgba(37,99,235,0.08)]"
                    : "border-[var(--border-input)] bg-white hover:border-[var(--primary)]/35"
                }`}
              >
                <div className="mb-4 flex items-center gap-3">
                  <div className="flex size-11 items-center justify-center rounded-2xl bg-[var(--primary)]/10 text-[var(--primary)]">
                    <Icon className="size-5" />
                  </div>
                  <div>
                    <p className="text-base font-semibold text-[var(--text-primary)]">
                      {config.title}
                    </p>
                    <p className="text-xs uppercase tracking-[0.18em] text-[var(--text-secondary)]">
                      {selected ? "Selected" : "Choose"}
                    </p>
                  </div>
                </div>
                <p className="text-sm leading-6 text-[var(--text-secondary)]">
                  {config.description}
                </p>
              </button>
            );
          })}
        </div>

        <div className="space-y-3">
          <label
            htmlFor="workspace-name"
            className="text-sm font-medium text-[var(--text-primary)]"
          >
            {workspaceType === "individual" ? "Personal workspace name" : "Organization name"}
          </label>
          <input
            id="workspace-name"
            value={workspaceName}
            onChange={(event) => setWorkspaceName(event.target.value)}
            placeholder={
              workspaceType === "individual"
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
            You can review and rename your workspace later in settings.
          </p>
          <button
            type="submit"
            disabled={pageStatus === "submitting"}
            className="inline-flex min-w-[180px] items-center justify-center gap-2 rounded-2xl bg-[var(--primary)] px-5 py-3 text-sm font-medium text-white transition hover:bg-[var(--primary)]/90 disabled:cursor-not-allowed disabled:opacity-70"
          >
            {pageStatus === "submitting" ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Creating workspace
              </>
            ) : (
              "Continue to invoices"
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
