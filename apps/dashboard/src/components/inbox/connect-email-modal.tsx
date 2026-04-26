"use client";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Mail, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/lib/toast";

interface ConnectEmailModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ConnectEmailModal({ open, onOpenChange }: ConnectEmailModalProps) {
  const [connecting, setConnecting] = useState<string | null>(null);

  const handleConnect = async (provider: "google" | "microsoft") => {
    setConnecting(provider);
    try {
      const res = await fetch("/api/settings/email-accounts/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error?.message ?? "Connection failed");
      }

      const data = await res.json();
      if (data.authorizationUrl) {
        window.location.href = data.authorizationUrl;
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Connection failed");
      setConnecting(null);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg bg-background p-6 shadow-lg">
          <div className="flex items-center justify-between">
            <Dialog.Title className="text-base font-semibold">
              Connect Email Account
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-md p-1 text-muted-foreground hover:bg-accent"
              >
                <X className="size-4" />
              </button>
            </Dialog.Close>
          </div>

          <Dialog.Description className="mt-2 text-sm text-muted-foreground">
            Connect your email to automatically find and process invoices.
          </Dialog.Description>

          <div className="mt-6 space-y-3">
            <Button
              variant="outline"
              className="w-full justify-start gap-3"
              disabled={connecting !== null}
              onClick={() => handleConnect("google")}
            >
              <Mail className="size-4 text-red-500" />
              {connecting === "google" ? "Connecting..." : "Connect Gmail"}
            </Button>

            <Button
              variant="outline"
              className="w-full justify-start gap-3"
              disabled={connecting !== null}
              onClick={() => handleConnect("microsoft")}
            >
              <Mail className="size-4 text-blue-500" />
              {connecting === "microsoft" ? "Connecting..." : "Connect Outlook"}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
