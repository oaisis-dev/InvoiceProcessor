"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import {
  Mail,
  Loader2,
  Trash2,
  Power,
  PowerOff,
  AlertCircle,
  CheckCircle2,
  Clock,
} from "lucide-react";
import { toast } from "sonner";

import { GlassCard } from "@/components/ui/glass-card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
  type EmailAccountPayload,
  getEmailAccounts,
  connectEmailAccount,
  updateEmailAccount,
  deleteEmailAccount,
} from "@/lib/api-client";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type EmailAccountRow = EmailAccountPayload["accounts"][0];

// ---------------------------------------------------------------------------
// Provider icon / label helpers
// ---------------------------------------------------------------------------

const PROVIDER_META: Record<string, { label: string; color: string }> = {
  google: { label: "Gmail", color: "bg-red-100 text-red-700" },
  microsoft: { label: "Outlook", color: "bg-blue-100 text-blue-700" },
};

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function EmailAccountsClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [accounts, setAccounts] = useState<EmailAccountRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const hasActiveInbox = accounts.some((account) => account.is_active);

  // Load accounts
  const loadAccounts = useCallback(async () => {
    try {
      const data = await getEmailAccounts();
      setAccounts(data.accounts);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to load email accounts";
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  // Handle OAuth callback result from URL params
  useEffect(() => {
    const success = searchParams.get("success");
    const error = searchParams.get("error");
    const email = searchParams.get("email");

    if (success === "connected" && email) {
      toast.success(`Connected ${email}`);
      router.replace("/settings/email-accounts");
    } else if (error) {
      const messages: Record<string, string> = {
        access_denied: "You denied access to the email account",
        missing_code: "OAuth callback was missing the authorization code",
        invalid_state: "OAuth state parameter was invalid",
        invalid_location_scope:
          "The inbox must remain attached to the workspace default location.",
        token_exchange_failed: "Failed to exchange the authorization code",
        no_refresh_token:
          "Google did not return a refresh token. Try disconnecting and reconnecting.",
        userinfo_failed: "Failed to retrieve email address from Google",
        server_config: "Server is missing OAuth configuration",
        default_location_missing:
          "This workspace is missing a default location. Please contact support.",
        active_inbox_exists:
          "Only one inbox can be active at a time. Disconnect the current inbox before connecting another.",
        save_failed: "Failed to save the email account",
      };
      toast.error(messages[error] || `OAuth error: ${error}`);
      router.replace("/settings/email-accounts");
    }
  }, [searchParams, router]);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  // Connect Gmail
  const handleConnect = useCallback(async () => {
    setConnecting(true);
    try {
      const { authorization_url } = await connectEmailAccount("google");
      window.location.href = authorization_url;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to start OAuth flow";
      toast.error(message);
      setConnecting(false);
    }
  }, []);

  if (loading) {
    return (
      <GlassCard className="p-[25px]">
        <div className="flex items-center justify-center py-12 text-[var(--text-secondary)]">
          <Loader2 className="size-5 animate-spin mr-2" />
          Loading email accounts...
        </div>
      </GlassCard>
    );
  }

  return (
    <div className="space-y-6">
      {/* Connect button */}
      <GlassCard className="p-[25px]">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-[var(--text-primary)] tracking-tight">
              Connected Accounts
            </h2>
            <p className="text-sm text-[var(--text-secondary)] mt-0.5">
              {accounts.length === 0
                ? "No email accounts connected yet"
                : `${accounts.length} account${accounts.length !== 1 ? "s" : ""} connected`}
            </p>
          </div>
          <Button
            onClick={handleConnect}
            disabled={connecting || hasActiveInbox}
            className="h-10 px-4 rounded-[var(--radius-sm)] bg-[var(--primary)] text-white font-medium text-sm cursor-pointer hover:bg-[var(--primary)]/90"
          >
            {connecting ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Mail className="size-4" />
            )}
            {connecting
              ? "Redirecting..."
              : hasActiveInbox
                ? "Inbox Connected"
                : "Connect Gmail"}
          </Button>
        </div>
      </GlassCard>

      {/* Account cards */}
      {accounts.map((account) => (
        <EmailAccountCard
          key={account.id}
          account={account}
          onUpdated={loadAccounts}
          onDeleted={loadAccounts}
        />
      ))}

      {accounts.length === 0 && (
        <GlassCard className="p-[25px]">
          <div className="text-center py-8">
            <Mail className="size-10 mx-auto text-[var(--text-secondary)]/40 mb-3" />
            <p className="text-sm font-medium text-[var(--text-primary)]">
              No email accounts connected
            </p>
            <p className="text-sm text-[var(--text-secondary)] mt-1 max-w-md mx-auto">
              Connect a Gmail or Google Workspace inbox to automatically
              process invoice PDF attachments from incoming emails.
            </p>
          </div>
        </GlassCard>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Individual account card
// ---------------------------------------------------------------------------

function EmailAccountCard({
  account,
  onUpdated,
  onDeleted,
}: {
  account: EmailAccountRow;
  onUpdated: () => void;
  onDeleted: () => void;
}) {
  const [isPending, startTransition] = useTransition();
  const [subjectFilter, setSubjectFilter] = useState(account.subject_filter);
  const [editingFilter, setEditingFilter] = useState(false);

  const meta = PROVIDER_META[account.provider] ?? {
    label: account.provider,
    color: "bg-gray-100 text-gray-700",
  };

  const handleToggleActive = useCallback(() => {
    startTransition(async () => {
      try {
        await updateEmailAccount(account.id, {
          is_active: !account.is_active,
        });
        toast.success(
          account.is_active ? "Email intake paused" : "Email intake resumed"
        );
        onUpdated();
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to update account"
        );
      }
    });
  }, [account.id, account.is_active, onUpdated]);

  const handleSaveFilter = useCallback(() => {
    const trimmed = subjectFilter.trim();
    if (trimmed === account.subject_filter) {
      setEditingFilter(false);
      return;
    }
    startTransition(async () => {
      try {
        await updateEmailAccount(account.id, {
          subject_filter: trimmed || "Invoice Upload",
        });
        toast.success("Subject filter updated");
        setEditingFilter(false);
        onUpdated();
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to update filter"
        );
      }
    });
  }, [account.id, account.subject_filter, subjectFilter, onUpdated]);

  const handleDisconnect = useCallback(() => {
    startTransition(async () => {
      try {
        await deleteEmailAccount(account.id);
        toast.success(`Disconnected ${account.email_address}`);
        onDeleted();
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to disconnect"
        );
      }
    });
  }, [account.id, account.email_address, onDeleted]);

  return (
    <GlassCard className="p-[25px]">
      {/* Header row */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="size-10 rounded-full bg-[var(--bg-secondary)] flex items-center justify-center shrink-0">
            <Mail className="size-5 text-[var(--text-secondary)]" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
              {account.email_address}
            </p>
            <div className="flex items-center gap-2 mt-0.5">
              <Badge className={`text-[10px] ${meta.color}`}>
                {meta.label}
              </Badge>
              <AccountStatusBadge account={account} />
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={handleToggleActive}
            disabled={isPending}
            className="h-8 px-3 text-xs cursor-pointer"
          >
            {account.is_active ? (
              <PowerOff className="size-3.5" />
            ) : (
              <Power className="size-3.5" />
            )}
            {account.is_active ? "Pause" : "Resume"}
          </Button>

          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                disabled={isPending}
                className="h-8 px-3 text-xs text-red-600 hover:text-red-700 hover:bg-red-50 cursor-pointer"
              >
                <Trash2 className="size-3.5" />
                Disconnect
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Disconnect email account?</AlertDialogTitle>
                <AlertDialogDescription>
                  This will stop polling{" "}
                  <span className="font-medium">{account.email_address}</span>{" "}
                  for invoices and remove the stored OAuth tokens. You can
                  reconnect at any time.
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
        </div>
      </div>

      {/* Details / config */}
      <div className="mt-4 pt-4 border-t border-[var(--border-input)]">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Subject filter */}
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-[var(--text-secondary)]">
              Subject Filter
            </Label>
            {editingFilter ? (
              <div className="flex gap-2">
                <Input
                  value={subjectFilter}
                  onChange={(e) => setSubjectFilter(e.target.value)}
                  placeholder="Invoice Upload"
                  className="h-8 text-sm rounded-[var(--radius-sm)] border-[var(--border-input)] bg-white px-2.5"
                />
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
                    setEditingFilter(false);
                  }}
                  className="h-8 px-3 text-xs cursor-pointer"
                >
                  Cancel
                </Button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setEditingFilter(true)}
                className="text-sm text-[var(--text-primary)] hover:underline cursor-pointer text-left"
              >
                {account.subject_filter || "Invoice Upload"}
              </button>
            )}
          </div>

          {/* Last polled */}
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-[var(--text-secondary)]">
              Last Polled
            </Label>
            <p className="text-sm text-[var(--text-primary)]">
              {account.last_polled_at
                ? new Date(account.last_polled_at).toLocaleString()
                : "Never"}
            </p>
          </div>
        </div>

        {/* Error message */}
        {account.last_error && (
          <div className="mt-3 flex items-start gap-2 rounded-[var(--radius-sm)] bg-red-50 p-3 text-sm text-red-700">
            <AlertCircle className="size-4 shrink-0 mt-0.5" />
            <span>{account.last_error}</span>
          </div>
        )}
      </div>
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// Status badge
// ---------------------------------------------------------------------------

function AccountStatusBadge({ account }: { account: EmailAccountRow }) {
  if (!account.is_active) {
    return (
      <Badge variant="outline" className="text-[10px] text-amber-600 border-amber-200">
        <PowerOff className="size-2.5" />
        Paused
      </Badge>
    );
  }

  if (account.consecutive_failures >= 3) {
    return (
      <Badge variant="outline" className="text-[10px] text-red-600 border-red-200">
        <AlertCircle className="size-2.5" />
        Failing
      </Badge>
    );
  }

  if (!account.last_polled_at) {
    return (
      <Badge variant="outline" className="text-[10px] text-[var(--text-secondary)] border-[var(--border-input)]">
        <Clock className="size-2.5" />
        Pending
      </Badge>
    );
  }

  return (
    <Badge variant="outline" className="text-[10px] text-green-600 border-green-200">
      <CheckCircle2 className="size-2.5" />
      Active
    </Badge>
  );
}
