"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Trash2,
  MoreVertical,
  CheckCircle,
  XCircle,
  Ban,
  Search,
} from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { toast } from "sonner";
import { EmailStatusBadge } from "@/components/email-status-badge";
import { InboxSourceIcon } from "./inbox-source-icon";
import { cn } from "@/lib/utils";
import type { EmailIngestionWithAttachments, EmailIngestionSource } from "@/types/database";

interface InboxDetailsProps {
  itemId?: string;
  onClose: () => void;
  onDeleted: () => void;
}

function formatDetailDate(dateStr: string): string {
  const date = new Date(dateStr);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const year = date.getFullYear();
  return `${month}/${day}/${year}`;
}

export function InboxDetails({ itemId, onClose, onDeleted }: InboxDetailsProps) {
  const queryClient = useQueryClient();
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  const { data: item, isLoading } = useQuery({
    queryKey: ["inbox-item", itemId],
    queryFn: async () => {
      const res = await fetch(`/api/inbox/${itemId}`);
      if (!res.ok) throw new Error("Failed to fetch item");
      return res.json() as Promise<EmailIngestionWithAttachments>;
    },
    enabled: !!itemId,
  });

  const updateMutation = useMutation({
    mutationFn: async (updates: Record<string, unknown>) => {
      const res = await fetch(`/api/inbox/${itemId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });
      if (!res.ok) throw new Error("Failed to update");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inbox-item", itemId] });
      queryClient.invalidateQueries({ queryKey: ["inbox"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/inbox/${itemId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete");
    },
    onSuccess: () => {
      toast.success("Item deleted");
      queryClient.invalidateQueries({ queryKey: ["inbox"] });
      onDeleted();
    },
  });

  // Empty state when no item selected
  if (!itemId) {
    return (
      <div className="hidden md:flex h-full w-[614px] shrink-0 flex-col border border-[#1a1a1a] bg-[#0e0e0e] items-center justify-center">
        <p className="text-sm text-[#555]">Select an item to preview</p>
      </div>
    );
  }

  if (isLoading || !item) {
    return (
      <div className="hidden md:flex h-full w-[614px] shrink-0 items-center justify-center border border-[#1a1a1a] bg-[#0e0e0e]">
        <div className="size-6 animate-spin rounded-full border-2 border-white/30 border-t-white/80" />
      </div>
    );
  }

  const source = (item as Record<string, unknown>).source as EmailIngestionSource | undefined;
  const displayName = item.display_name || item.from_email;
  const attachments = item.email_attachments ?? [];

  return (
    <div className="hidden md:flex h-full w-[614px] shrink-0 flex-col border border-[#1a1a1a] bg-[#0e0e0e] overflow-hidden">
      {/* Header toolbar */}
      <div className="flex items-center justify-between p-2 h-[52px] shrink-0">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowDeleteDialog(true)}
            className="rounded-md p-2 text-[#666] hover:bg-[#1a1a1a] hover:text-white transition-colors"
          >
            <Trash2 className="size-4" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          <div className="pr-1">
            <InboxSourceIcon source={source ?? "email"} />
          </div>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                className="rounded-md p-2 text-[#666] hover:bg-[#1a1a1a] hover:text-white transition-colors"
              >
                <MoreVertical className="size-4" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={4}
                className="z-50 min-w-[180px] rounded-lg border border-[#2a2a2a] bg-[#141414] p-1 shadow-xl"
              >
                {item.status !== "completed" ? (
                  <DropdownMenu.Item
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-[#999] outline-none hover:bg-[#1d1d1d] hover:text-white"
                    onSelect={() => updateMutation.mutate({ status: "completed" })}
                  >
                    <CheckCircle className="size-3.5" />
                    Mark done
                  </DropdownMenu.Item>
                ) : (
                  <DropdownMenu.Item
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-[#999] outline-none hover:bg-[#1d1d1d] hover:text-white"
                    onSelect={() => updateMutation.mutate({ status: "pending" })}
                  >
                    <XCircle className="size-3.5" />
                    Mark pending
                  </DropdownMenu.Item>
                )}

                {item.from_email && item.from_email !== "upload" && (
                  <>
                    <DropdownMenu.Separator className="my-1 h-px bg-[#222]" />
                    <DropdownMenu.Item
                      className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-[#999] outline-none hover:bg-[#1d1d1d] hover:text-white"
                      onSelect={async () => {
                        const domain = item.from_email.split("@")[1];
                        if (!domain) return;
                        const res = await fetch("/api/settings/email-accounts/blocklist", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ type: "domain", value: domain }),
                        });
                        if (res.ok) toast.success(`Blocked domain: ${domain}`);
                      }}
                    >
                      <Ban className="size-3.5" />
                      Block domain
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-[#999] outline-none hover:bg-[#1d1d1d] hover:text-white"
                      onSelect={async () => {
                        const res = await fetch("/api/settings/email-accounts/blocklist", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ type: "email", value: item.from_email }),
                        });
                        if (res.ok) toast.success(`Blocked: ${item.from_email}`);
                      }}
                    >
                      <Ban className="size-3.5" />
                      Block email
                    </DropdownMenu.Item>
                  </>
                )}

                <DropdownMenu.Separator className="my-1 h-px bg-[#222]" />
                <DropdownMenu.Item
                  className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-red-400 outline-none hover:bg-red-500/10"
                  onSelect={() => setShowDeleteDialog(true)}
                >
                  <Trash2 className="size-3.5" />
                  Delete
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      </div>

      {/* Separator */}
      <div className="h-px bg-[#1a1a1a] shrink-0" />

      {/* Vendor info header */}
      <div className="flex items-start p-4 shrink-0">
        <div className="flex items-start gap-4 text-sm">
          {/* Avatar */}
          <div className="flex size-10 items-center justify-center rounded-full bg-[#1a1a1a] text-sm font-medium text-[#888] shrink-0">
            {displayName?.charAt(0)?.toUpperCase() ?? "?"}
          </div>
          <div className="grid gap-1">
            <div className="font-semibold text-white">{displayName}</div>
            <div className="text-xs text-[#888]">
              {item.amount != null && (
                <span>{item.currency ?? "$"}{Number(item.amount).toFixed(2)}</span>
              )}
            </div>
          </div>
        </div>
        <div className="ml-auto text-right">
          <div className="text-xs text-[#666]">
            {formatDetailDate(item.created_at)}
          </div>
        </div>
      </div>

      {/* Separator */}
      <div className="h-px bg-[#1a1a1a] shrink-0" />

      {/* Document preview area */}
      <div className="flex-1 overflow-y-auto scrollbar-hide">
        {attachments.length > 0 ? (
          <div className="p-4 space-y-4">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="rounded-lg bg-white overflow-hidden"
              >
                {/* Document header */}
                <div className="px-8 py-6">
                  <h2 className="text-lg font-semibold text-gray-900 mb-4">Invoice</h2>

                  <div className="space-y-1 text-sm text-gray-700">
                    <div className="flex gap-4">
                      <span className="font-medium text-gray-900">Invoice number</span>
                      <span>{att.filename?.replace(/\.[^.]+$/, "") ?? "N/A"}</span>
                    </div>
                    <div className="flex gap-4">
                      <span className="font-medium text-gray-900">Date of issue</span>
                      <span>{formatDetailDate(item.created_at)}</span>
                    </div>
                  </div>

                  <div className="mt-6 grid grid-cols-2 gap-8 text-sm">
                    <div>
                      <p className="font-semibold text-gray-900">{displayName}</p>
                      {item.from_email && item.from_email !== "upload" && (
                        <p className="text-gray-500 mt-1">{item.from_email}</p>
                      )}
                    </div>
                    {item.website && (
                      <div>
                        <p className="font-semibold text-gray-900">Bill to</p>
                        <p className="text-gray-500 mt-1">{item.website}</p>
                      </div>
                    )}
                  </div>

                  {item.amount != null && (
                    <div className="mt-8 border-t border-gray-200 pt-4">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-gray-500 border-b border-gray-200">
                            <th className="text-left py-2 font-normal">Description</th>
                            <th className="text-right py-2 font-normal">Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td className="py-2 text-gray-700">{item.subject || att.filename}</td>
                            <td className="py-2 text-right text-gray-700">
                              {item.currency ?? "$"}{Number(item.amount).toFixed(2)}
                            </td>
                          </tr>
                        </tbody>
                        <tfoot>
                          <tr className="border-t border-gray-200">
                            <td className="pt-3 text-right font-semibold text-gray-900 pr-4">Total</td>
                            <td className="pt-3 text-right font-semibold text-gray-900">
                              {item.currency ?? "$"}{Number(item.amount).toFixed(2)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}
                </div>

                {/* Attachment status */}
                <div className="border-t border-gray-100 px-8 py-3 flex items-center justify-between bg-gray-50">
                  <span className="text-xs text-gray-500">{att.filename}</span>
                  <div className="flex items-center gap-2">
                    <EmailStatusBadge status={att.status as "pending" | "completed" | "failed"} />
                    {att.invoice && (
                      <a
                        href={`/n/${att.invoice.id}`}
                        className="text-xs text-blue-600 hover:underline"
                      >
                        View invoice
                      </a>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex h-full items-center justify-center">
            <p className="text-sm text-[#555]">No attachments</p>
          </div>
        )}

        {/* Error message */}
        {item.error_message && (
          <div className="mx-4 mb-4 rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2">
            <p className="text-xs font-medium text-red-400">Error</p>
            <p className="text-xs text-red-400/80">{item.error_message}</p>
          </div>
        )}
      </div>

      {/* Bottom transaction selector bar */}
      <div className="shrink-0 border-t border-[#1a1a1a] bg-[#0e0e0e] p-2">
        <div className="flex items-center h-12 rounded-lg border border-[#2a2a2a] bg-transparent px-4">
          <Search className="size-4 text-[#555] shrink-0" />
          <input
            type="text"
            placeholder="Select a transaction"
            className="flex-1 bg-transparent px-3 text-sm text-white placeholder:text-[#555] focus:outline-none"
            readOnly
          />
          <button type="button" className="text-[#555] hover:text-white transition-colors">
            <svg width="14" height="14" viewBox="0 0 15 15" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M1 3h13M3 7.5h9M5.5 12h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>

      {/* Delete confirmation */}
      <AlertDialog.Root open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
          <AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border border-[#2a2a2a] bg-[#141414] p-6 shadow-xl">
            <AlertDialog.Title className="text-base font-semibold text-white">
              Delete inbox item?
            </AlertDialog.Title>
            <AlertDialog.Description className="mt-2 text-sm text-[#888]">
              This will permanently delete this item and its attachments.
            </AlertDialog.Description>
            <div className="mt-4 flex justify-end gap-2">
              <AlertDialog.Cancel asChild>
                <button
                  type="button"
                  className="rounded-md border border-[#2a2a2a] px-3 py-1.5 text-sm text-[#999] hover:bg-[#1a1a1a] hover:text-white"
                >
                  Cancel
                </button>
              </AlertDialog.Cancel>
              <AlertDialog.Action asChild>
                <button
                  type="button"
                  onClick={() => deleteMutation.mutate()}
                  className="rounded-md bg-red-600 px-3 py-1.5 text-sm text-white hover:bg-red-500"
                >
                  Delete
                </button>
              </AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </div>
  );
}
