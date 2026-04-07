"use client";

import { Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { InboxHeader } from "@/components/inbox/inbox-header";
import { InboxView } from "@/components/inbox/inbox-view";
import { InboxUploadZone } from "@/components/inbox/inbox-upload-zone";
import { InboxBulkActions } from "@/components/inbox/inbox-bulk-actions";
import { ConnectEmailModal } from "@/components/inbox/connect-email-modal";

function InboxSkeleton() {
  return (
    <div className="flex h-full items-center justify-center">
      <div className="size-6 animate-spin rounded-full border-2 border-white/30 border-t-white/80" />
    </div>
  );
}

export default function EmailInboxPage() {
  const [showConnectModal, setShowConnectModal] = useState(false);

  const { data: accountsData } = useQuery({
    queryKey: ["email-accounts-check"],
    queryFn: async () => {
      const res = await fetch("/api/settings/email-accounts");
      if (!res.ok) return { currentAccount: null };
      return res.json();
    },
    staleTime: 60 * 1000,
  });

  const hasAccounts = !!accountsData?.currentAccount;

  return (
    <InboxUploadZone>
      <div className="flex h-[calc(100vh-60px)] flex-col bg-black text-white -m-4 md:-m-6 p-0 overflow-hidden">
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
