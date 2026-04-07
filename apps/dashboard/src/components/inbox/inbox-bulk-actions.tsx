"use client";

import { useState } from "react";
import { Trash2, X } from "lucide-react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import { useInboxStore } from "@/store/inbox";

export function InboxBulkActions() {
  const queryClient = useQueryClient();
  const { selectedIds, clearSelection } = useInboxStore();
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  const selectedCount = Object.keys(selectedIds).length;

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const ids = Object.keys(selectedIds);
      const res = await fetch("/api/inbox", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      if (!res.ok) throw new Error("Failed to delete");
      return res.json();
    },
    onSuccess: (data) => {
      toast.success(`${data.deleted} item(s) deleted`);
      clearSelection();
      queryClient.invalidateQueries({ queryKey: ["inbox"] });
    },
    onError: () => {
      toast.error("Failed to delete items");
    },
  });

  return (
    <AnimatePresence>
      {selectedCount > 0 && (
        <motion.div
          initial={{ y: 100, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 100, opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-[#2a2a2a] bg-[rgba(10,10,10,0.85)] px-4 py-2.5 shadow-xl backdrop-blur-lg"
        >
          <span className="text-sm font-medium text-white">
            {selectedCount} selected
          </span>

          <button
            type="button"
            onClick={clearSelection}
            className="rounded-md p-1 text-[#666] hover:bg-[#1a1a1a] hover:text-white"
          >
            <X className="size-4" />
          </button>

          <div className="h-4 w-px bg-[#2a2a2a]" />

          <button
            type="button"
            onClick={() => setShowDeleteDialog(true)}
            className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-red-400 hover:bg-red-500/10"
          >
            <Trash2 className="size-3.5" />
            Delete
          </button>

          <AlertDialog.Root open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
            <AlertDialog.Portal>
              <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
              <AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border border-[#2a2a2a] bg-[#141414] p-6 shadow-xl">
                <AlertDialog.Title className="text-base font-semibold text-white">
                  Delete {selectedCount} item{selectedCount !== 1 ? "s" : ""}?
                </AlertDialog.Title>
                <AlertDialog.Description className="mt-2 text-sm text-[#888]">
                  This will permanently delete the selected items and their attachments.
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
                      disabled={deleteMutation.isPending}
                      className="rounded-md bg-red-600 px-3 py-1.5 text-sm text-white hover:bg-red-500 disabled:opacity-50"
                    >
                      {deleteMutation.isPending ? "Deleting..." : "Delete"}
                    </button>
                  </AlertDialog.Action>
                </div>
              </AlertDialog.Content>
            </AlertDialog.Portal>
          </AlertDialog.Root>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
