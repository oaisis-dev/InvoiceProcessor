"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Mail, RefreshCw, Trash2, AlertCircle, CheckCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { formatDistanceToNow } from "@/lib/format";
import type { EmailAccount } from "@/types/database";

export function InboxConnectedAccounts() {
  const { data, isLoading, refetch } = useQuery({
    queryKey: ["email-accounts"],
    queryFn: async () => {
      const res = await fetch("/api/settings/email-accounts");
      if (!res.ok) throw new Error("Failed to fetch accounts");
      return res.json();
    },
  });

  const account = data?.currentAccount as EmailAccount | null;

  if (isLoading) {
    return (
      <div className="animate-pulse space-y-3">
        <div className="h-16 rounded-lg bg-muted" />
      </div>
    );
  }

  if (!account) {
    return (
      <div className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
        No email account connected.
      </div>
    );
  }

  const isHealthy = account.is_active && !account.disconnected_at;
  const lastPolled = account.last_polled_at
    ? formatDistanceToNow(account.last_polled_at)
    : "Never";

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between rounded-lg border px-4 py-3">
        <div className="flex items-center gap-3">
          <Mail className={cn(
            "size-5",
            account.provider === "google" ? "text-red-500" : "text-blue-500",
          )} />
          <div>
            <p className="text-sm font-medium">{account.email_address}</p>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {isHealthy ? (
                <>
                  <CheckCircle className="size-3 text-green-500" />
                  <span>Connected</span>
                </>
              ) : (
                <>
                  <AlertCircle className="size-3 text-amber-500" />
                  <span>{account.disconnected_at ? "Disconnected" : "Needs attention"}</span>
                </>
              )}
              <span>&middot;</span>
              <span>Last synced: {lastPolled}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <SyncButton accountId={account.id} onSynced={() => refetch()} />
          <DisconnectButton accountId={account.id} onDisconnected={() => refetch()} />
        </div>
      </div>

      {account.last_error && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {account.last_error}
        </div>
      )}
    </div>
  );
}

function SyncButton({ accountId, onSynced }: { accountId: string; onSynced: () => void }) {
  const [syncing, setSyncing] = useState(false);

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await fetch(`/api/settings/email-accounts/${accountId}/test`, {
        method: "POST",
      });
      if (!res.ok) throw new Error("Sync failed");
      toast.success("Sync triggered");
      onSynced();
    } catch {
      toast.error("Failed to sync");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={handleSync}
      disabled={syncing}
    >
      <RefreshCw className={cn("size-3.5", syncing && "animate-spin")} />
    </Button>
  );
}

function DisconnectButton({ accountId, onDisconnected }: { accountId: string; onDisconnected: () => void }) {
  const [disconnecting, setDisconnecting] = useState(false);

  const handleDisconnect = async () => {
    if (!confirm("Disconnect this email account?")) return;
    setDisconnecting(true);
    try {
      const res = await fetch(`/api/settings/email-accounts/${accountId}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Failed to disconnect");
      toast.success("Account disconnected");
      onDisconnected();
    } catch {
      toast.error("Failed to disconnect");
    } finally {
      setDisconnecting(false);
    }
  };

  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={handleDisconnect}
      disabled={disconnecting}
      className="text-muted-foreground hover:text-error"
    >
      <Trash2 className="size-3.5" />
    </Button>
  );
}
