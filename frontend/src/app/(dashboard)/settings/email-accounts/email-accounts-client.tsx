"use client";

import { useCallback, useEffect, useState, useTransition, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  Power,
  PowerOff,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  connectEmailAccount,
  deleteEmailAccount,
  getEmailAccounts,
  testEmailAccount,
  type EmailAccountPayload,
  updateEmailAccount,
} from "@/lib/api-client";
import {
  EMAIL_PROVIDER_META,
  EMAIL_PROVIDER_OPTIONS,
  isEmailAccountProvider,
} from "@/lib/email-provider-catalog";
import type { EmailAccountProvider, UserRole } from "@/types/database";

type EmailAccountRow = EmailAccountPayload["accounts"][0];

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied: "You denied access to the email account.",
  missing_code: "OAuth callback was missing the authorization code.",
  invalid_state: "OAuth state parameter was invalid.",
  session_required: "Sign in again before finishing the inbox connection.",
  session_mismatch:
    "This inbox connection belongs to a different session. Start the connection again from settings.",
  invalid_location_scope:
    "The inbox must remain attached to the workspace default location.",
  token_exchange_failed: "Failed to exchange the authorization code.",
  no_refresh_token:
    "The provider did not return a refresh token. Try disconnecting and reconnecting.",
  userinfo_failed: "Failed to retrieve the mailbox identity from the provider.",
  server_config: "Server is missing OAuth configuration.",
  default_location_missing:
    "This workspace is missing a default location. Please contact support.",
  active_inbox_exists:
    "Only one inbox can be active at a time. Disconnect the current inbox before connecting another.",
  save_failed: "Failed to save the email account.",
};

type EmailAccountsClientProps = {
  role: UserRole | null;
};

export function EmailAccountsClient({ role }: EmailAccountsClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [accounts, setAccounts] = useState<EmailAccountRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);

  const isOwner = role === "admin";
  const primaryAccount =
    accounts.find((account) => account.is_active) ?? accounts[0] ?? null;
  const historicalCount =
    primaryAccount === null ? 0 : Math.max(accounts.length - 1, 0);

  const loadAccounts = useCallback(async () => {
    try {
      const data = await getEmailAccounts();
      setAccounts(data.accounts);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to load email inbox status.";
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const success = searchParams.get("success");
    const error = searchParams.get("error");
    const email = searchParams.get("email");
    const verification = searchParams.get("verification");

    if (success === "connected" && email) {
      if (verification === "failed") {
        toast.warning(`Connected ${email}, but the first verification failed.`);
      } else {
        toast.success(`Connected ${email}`);
      }
      router.replace("/settings/email-accounts");
      return;
    }

    if (error) {
      toast.error(OAUTH_ERROR_MESSAGES[error] || `OAuth error: ${error}`);
      router.replace("/settings/email-accounts");
    }
  }, [router, searchParams]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const handleConnect = useCallback(async (provider: EmailAccountProvider) => {
    setConnecting(true);
    try {
      const { authorization_url } = await connectEmailAccount(provider);
      window.location.href = authorization_url;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to start OAuth flow.";
      toast.error(message);
      setConnecting(false);
    }
  }, []);

  if (loading) {
    return (
      <GlassCard className="p-[25px]">
        <div className="flex items-center justify-center py-12 text-[var(--text-secondary)]">
          <Loader2 className="mr-2 size-5 animate-spin" />
          Loading inbox settings...
        </div>
      </GlassCard>
    );
  }

  return (
    <div className="space-y-6">
      <GlassCard className="p-[25px]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold text-[var(--text-primary)] tracking-tight">
                Workspace inbox
              </h2>
              <Badge variant="outline" className="text-[10px] uppercase tracking-[0.14em]">
                One inbox per workspace
              </Badge>
            </div>
            <p className="max-w-2xl text-sm text-[var(--text-secondary)]">
              The connected inbox lives on your default location so we can expand to
              multi-location intake later without changing ownership again.
            </p>
          </div>

          {!isOwner ? (
            <div className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--border-input)] bg-white/60 px-3 py-2 text-sm text-[var(--text-secondary)]">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" />
              <span>Managers can monitor inbox health here. Only owners can change the connection.</span>
            </div>
          ) : null}
        </div>
      </GlassCard>

      {primaryAccount ? (
        <InboxCard
          key={`${primaryAccount.id}:${primaryAccount.updated_at}`}
          account={primaryAccount}
          historicalCount={historicalCount}
          isOwner={isOwner}
          onUpdated={loadAccounts}
        />
      ) : (
        <EmptyInboxState isOwner={isOwner} connecting={connecting} onConnect={handleConnect} />
      )}
    </div>
  );
}

function EmptyInboxState({
  isOwner,
  connecting,
  onConnect,
}: {
  isOwner: boolean;
  connecting: boolean;
  onConnect: (provider: EmailAccountProvider) => void;
}) {
  return (
    <GlassCard className="p-[25px]">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-3">
          <div className="flex size-12 items-center justify-center rounded-full bg-[var(--bg-secondary)]">
            <Mail className="size-6 text-[var(--text-secondary)]" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-[var(--text-primary)]">
              No inbox connected yet
            </h3>
            <p className="max-w-xl text-sm text-[var(--text-secondary)]">
              Connect a dedicated billing inbox to monitor invoice attachments from
              suppliers. The inbox will be attached to your workspace default location.
            </p>
          </div>
          <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-input)] bg-white/60 p-3 text-sm text-[var(--text-secondary)]">
            Connect Gmail or Outlook using the same workspace-level intake flow.
          </div>
        </div>

        <div className="flex flex-col gap-2">
          {isOwner ? (
            EMAIL_PROVIDER_OPTIONS.map((provider, index) => (
              <Button
                key={provider.provider}
                variant={index === 0 ? "default" : "outline"}
                onClick={() => onConnect(provider.provider)}
                disabled={connecting}
                className={
                  index === 0
                    ? "h-10 px-4 rounded-[var(--radius-sm)] bg-[var(--primary)] text-white font-medium text-sm cursor-pointer hover:bg-[var(--primary)]/90"
                    : "h-10 px-4 text-sm border-[var(--border-input)] text-[var(--text-secondary)] cursor-pointer"
                }
              >
                {connecting && index === 0 ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Mail className="size-4" />
                )}
                {connecting ? "Redirecting..." : provider.connectLabel}
              </Button>
            ))
          ) : (
            <div className="rounded-[var(--radius-md)] border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              Ask an owner to connect the workspace inbox before email uploads can begin.
            </div>
          )}
        </div>
      </div>
    </GlassCard>
  );
}

function InboxCard({
  account,
  historicalCount,
  isOwner,
  onUpdated,
}: {
  account: EmailAccountRow;
  historicalCount: number;
  isOwner: boolean;
  onUpdated: () => void;
}) {
  const [isPending, startTransition] = useTransition();
  const [isEditingFilter, setIsEditingFilter] = useState(false);
  const [subjectFilter, setSubjectFilter] = useState(account.subject_filter);

  const providerMeta = isEmailAccountProvider(account.provider)
    ? EMAIL_PROVIDER_META[account.provider]
    : {
        label: account.provider,
        connectLabel: `Connect ${account.provider}`,
        badgeClassName: "bg-gray-100 text-gray-700",
      };

  const handleToggleActive = useCallback(() => {
    const nextActionLabel = isWorkerDisabled(account) ? "re-enabled" : "resumed";

    startTransition(async () => {
      try {
        await updateEmailAccount(account.id, {
          is_active: !account.is_active,
        });
        toast.success(account.is_active ? "Inbox paused." : `Inbox ${nextActionLabel}.`);
        onUpdated();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to update inbox status."
        );
      }
    });
  }, [account, onUpdated]);

  const handleSaveFilter = useCallback(() => {
    const trimmed = subjectFilter.trim();
    const nextFilter = trimmed || "Invoice Upload";

    if (nextFilter === account.subject_filter) {
      setIsEditingFilter(false);
      return;
    }

    startTransition(async () => {
      try {
        await updateEmailAccount(account.id, {
          subject_filter: nextFilter,
        });
        toast.success("Subject filter updated.");
        setIsEditingFilter(false);
        onUpdated();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to update subject filter."
        );
      }
    });
  }, [account.id, account.subject_filter, onUpdated, subjectFilter]);

  const handleDisconnect = useCallback(() => {
    startTransition(async () => {
      try {
        await deleteEmailAccount(account.id);
        toast.success(`Disconnected ${account.email_address}.`);
        onUpdated();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to disconnect inbox."
        );
      }
    });
  }, [account.email_address, account.id, onUpdated]);

  const handleTestConnection = useCallback(() => {
    startTransition(async () => {
      try {
        const result = await testEmailAccount(account.id);
        if (result.verification.status === "verified") {
          toast.success(result.verification.message);
        } else {
          toast.error(result.verification.message);
        }
        onUpdated();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to verify inbox access."
        );
      }
    });
  }, [account.id, onUpdated]);

  return (
    <GlassCard className="p-[25px]">
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--bg-secondary)]">
              <Mail className="size-5 text-[var(--text-secondary)]" />
            </div>
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-lg font-semibold text-[var(--text-primary)]">
                  {account.email_address}
                </p>
                <Badge className={`text-[10px] ${providerMeta.badgeClassName}`}>
                  {providerMeta.label}
                </Badge>
                <ConnectionStatusBadge account={account} />
                <VerificationStatusBadge account={account} />
              </div>
              <p className="max-w-2xl text-sm text-[var(--text-secondary)]">
                This inbox is attached to{" "}
                <span className="font-medium text-[var(--text-primary)]">
                  {account.location?.name ?? "the default location"}
                </span>
                {account.location?.is_default ? " (default location)." : "."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {isOwner ? (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleTestConnection}
                  disabled={isPending}
                  className="h-9 px-3 text-xs cursor-pointer"
                >
                  <ShieldCheck className="size-3.5" />
                  Test connection
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleToggleActive}
                  disabled={isPending}
                  className="h-9 px-3 text-xs cursor-pointer"
                >
                  {account.is_active ? (
                    <PowerOff className="size-3.5" />
                  ) : (
                    <Power className="size-3.5" />
                  )}
                  {account.is_active
                    ? "Pause"
                    : isWorkerDisabled(account)
                      ? "Re-enable"
                      : "Resume"}
                </Button>

                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isPending}
                      className="h-9 px-3 text-xs text-red-600 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="size-3.5" />
                      Disconnect
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Disconnect workspace inbox?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This stops invoice polling for{" "}
                        <span className="font-medium">{account.email_address}</span> and
                        removes the stored OAuth tokens. You can connect another inbox
                        after disconnecting this one.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel className="cursor-pointer">
                        Cancel
                      </AlertDialogCancel>
                      <AlertDialogAction
                        onClick={handleDisconnect}
                        className="bg-red-600 hover:bg-red-700 cursor-pointer"
                      >
                        Disconnect
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </>
            ) : (
              <div className="rounded-[var(--radius-md)] border border-[var(--border-input)] bg-white/60 px-3 py-2 text-sm text-[var(--text-secondary)]">
                Owner-only actions
              </div>
            )}
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <InfoField label="Subject filter">
            {isOwner ? (
              isEditingFilter ? (
                <div className="space-y-2">
                  <Input
                    value={subjectFilter}
                    onChange={(event) => setSubjectFilter(event.target.value)}
                    placeholder="Invoice Upload"
                    className="h-9 rounded-[var(--radius-sm)] border-[var(--border-input)] bg-white"
                  />
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      onClick={handleSaveFilter}
                      disabled={isPending}
                      className="h-8 px-3 text-xs cursor-pointer"
                    >
                      Save
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSubjectFilter(account.subject_filter);
                        setIsEditingFilter(false);
                      }}
                      className="h-8 px-3 text-xs cursor-pointer"
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsEditingFilter(true)}
                  className="text-left text-sm font-medium text-[var(--text-primary)] hover:underline cursor-pointer"
                >
                  {account.subject_filter || "Invoice Upload"}
                </button>
              )
            ) : (
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {account.subject_filter || "Invoice Upload"}
              </p>
            )}
          </InfoField>

          <InfoField label="Last verified">
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {formatTimestamp(account.last_verified_at)}
            </p>
          </InfoField>

          <InfoField label="Last successful poll">
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {formatTimestamp(account.last_polled_at)}
            </p>
          </InfoField>

          <InfoField label="Health">
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {describeHealth(account)}
            </p>
          </InfoField>
        </div>

        {historicalCount > 0 ? (
          <div className="rounded-[var(--radius-md)] border border-[var(--border-input)] bg-white/60 px-3 py-2 text-sm text-[var(--text-secondary)]">
            {historicalCount} historical inbox
            {historicalCount === 1 ? "" : "es"} exist for this workspace, but only the
            current inbox is shown here.
          </div>
        ) : null}

        {account.last_verification_error ? (
          <MessageBanner
            tone="warning"
            icon={<ShieldAlert className="size-4 shrink-0" />}
            message={account.last_verification_error}
          />
        ) : null}

        {account.last_error ? (
          <MessageBanner
            tone="danger"
            icon={<AlertCircle className="size-4 shrink-0" />}
            message={account.last_error}
          />
        ) : null}

        {isOwner ? (
          <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-input)] bg-white/60 px-3 py-2 text-sm text-[var(--text-secondary)]">
            Need a different inbox? Disconnect this one first, then connect the replacement.
          </div>
        ) : null}
      </div>
    </GlassCard>
  );
}

function InfoField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5 rounded-[var(--radius-md)] border border-[var(--border-input)] bg-white/70 p-4">
      <Label className="text-xs font-medium uppercase tracking-[0.12em] text-[var(--text-secondary)]">
        {label}
      </Label>
      {children}
    </div>
  );
}

function ConnectionStatusBadge({ account }: { account: EmailAccountRow }) {
  if (isWorkerDisabled(account)) {
    return (
      <Badge variant="outline" className="border-red-200 text-[10px] text-red-700">
        <AlertCircle className="size-2.5" />
        Worker disabled
      </Badge>
    );
  }

  if (!account.is_active) {
    return (
      <Badge variant="outline" className="border-amber-200 text-[10px] text-amber-700">
        <PowerOff className="size-2.5" />
        Paused
      </Badge>
    );
  }

  if (account.consecutive_failures >= 3) {
    return (
      <Badge variant="outline" className="border-red-200 text-[10px] text-red-700">
        <AlertCircle className="size-2.5" />
        Attention needed
      </Badge>
    );
  }

  if (!account.last_polled_at) {
    return (
      <Badge
        variant="outline"
        className="border-[var(--border-input)] text-[10px] text-[var(--text-secondary)]"
      >
        <Clock className="size-2.5" />
        Awaiting first poll
      </Badge>
    );
  }

  return (
    <Badge variant="outline" className="border-green-200 text-[10px] text-green-700">
      <CheckCircle2 className="size-2.5" />
      Active
    </Badge>
  );
}

function VerificationStatusBadge({ account }: { account: EmailAccountRow }) {
  if (account.last_verification_status === "verified") {
    return (
      <Badge variant="outline" className="border-emerald-200 text-[10px] text-emerald-700">
        <ShieldCheck className="size-2.5" />
        Verified
      </Badge>
    );
  }

  if (account.last_verification_status === "failed") {
    return (
      <Badge variant="outline" className="border-amber-200 text-[10px] text-amber-700">
        <ShieldAlert className="size-2.5" />
        Verification failed
      </Badge>
    );
  }

  return (
    <Badge
      variant="outline"
      className="border-[var(--border-input)] text-[10px] text-[var(--text-secondary)]"
    >
      <Clock className="size-2.5" />
      Not verified yet
    </Badge>
  );
}

function MessageBanner({
  tone,
  icon,
  message,
}: {
  tone: "warning" | "danger";
  icon: ReactNode;
  message: string;
}) {
  const className =
    tone === "danger"
      ? "border-red-200 bg-red-50 text-red-700"
      : "border-amber-200 bg-amber-50 text-amber-800";

  return (
    <div className={`flex items-start gap-2 rounded-[var(--radius-md)] border p-3 text-sm ${className}`}>
      {icon}
      <span>{message}</span>
    </div>
  );
}

function formatTimestamp(value: string | null) {
  if (!value) {
    return "Never";
  }

  return new Date(value).toLocaleString();
}

function isWorkerDisabled(account: EmailAccountRow) {
  return !account.is_active && account.consecutive_failures >= 5 && Boolean(account.last_error);
}

function describeHealth(account: EmailAccountRow) {
  if (isWorkerDisabled(account)) {
    return "Disabled after repeated worker failures";
  }

  if (!account.is_active) {
    return "Paused by owner";
  }

  if (account.consecutive_failures >= 3) {
    return `${account.consecutive_failures} consecutive worker failures`;
  }

  if (account.last_error) {
    return "Worker reported an error";
  }

  if (!account.last_polled_at) {
    return "Waiting for the first worker poll";
  }

  return "Healthy";
}
