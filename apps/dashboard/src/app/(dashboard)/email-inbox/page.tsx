"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { InboxHeader } from "@/components/inbox/inbox-header";
import { InboxView } from "@/components/inbox/inbox-view";
import { InboxUploadZone } from "@/components/inbox/inbox-upload-zone";
import { InboxBulkActions } from "@/components/inbox/inbox-bulk-actions";
import { ConnectEmailModal } from "@/components/inbox/connect-email-modal";

function InboxSkeleton() {
  return (
    <div className="flex h-full items-center justify-center">
      <div className="size-6 animate-spin rounded-full border-2 border-foreground/20 border-t-foreground/60" />
    </div>
  );
}

export default function EmailInboxPage() {
  const [showConnectModal, setShowConnectModal] = useState(false);
  const router = useRouter();
  const queryClient = useQueryClient();

  const { data: accountsData } = useQuery({
    queryKey: ["email-accounts-check"],
    queryFn: async () => {
      const res = await fetch("/api/settings/email-accounts");
      if (!res.ok) return { currentAccount: null };
      return res.json();
    },
    staleTime: 5 * 60 * 1000,
    // Don't block render — assume accounts exist and correct when data arrives
    placeholderData: { currentAccount: true },
  });

  const hasAccounts = !!accountsData?.currentAccount;

  // Auto-promote unlinked email attachments to invoice records and repair
  // any existing invoices that have bad classification data (e.g. vendor
  // stored as email address because the quick OCR failed).
  useEffect(() => {
    fetch("/api/inbox/process", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.created > 0) {
          console.log(`[inbox] promoted ${data.created} attachments to invoices`);
        }
      })
      .catch((err) => console.error("[inbox] process failed:", err));

    // Repair email invoices with bad vendor/amount data (idempotent — no-ops
    // once invoices have correct data). Refreshes inbox data when done so
    // the correct vendor/amount shows without a manual reload.
    fetch("/api/inbox/requeue", { method: "POST" })
      .then((res) => res.json())
      .then((data) => {
        if (data.fixed > 0) {
          console.log(`[inbox] fixed ${data.fixed} email invoices`);
          queryClient.invalidateQueries({ queryKey: ["inbox-invoices"] });
          router.refresh();
        }
      })
      .catch((err) => console.error("[inbox] requeue failed:", err));
  }, [queryClient, router]);

  return (
    <InboxUploadZone>
      <div className="flex h-[calc(100vh-60px)] flex-col bg-background text-foreground -m-4 md:-m-6 overflow-hidden pt-5 px-6">
        <h1 className="text-2xl font-bold tracking-tight text-foreground mb-4">Inbox</h1>
        <InboxHeader />

        <Suspense fallback={<InboxSkeleton />}>
          <InboxView hasAccounts={hasAccounts} />
        </Suspense>

        <InboxBulkActions />
      </div>

      <ConnectEmailModal
        open={showConnectModal}
        onOpenChange={setShowConnectModal}
      />
    </InboxUploadZone>
  );
}
