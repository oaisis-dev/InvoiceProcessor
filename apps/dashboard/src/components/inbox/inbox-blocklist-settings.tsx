"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/lib/toast";
import type { EmailBlocklistEntry } from "@/types/database";

export function InboxBlocklistSettings() {
  const queryClient = useQueryClient();
  const [newType, setNewType] = useState<"email" | "domain">("email");
  const [newValue, setNewValue] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["email-blocklist"],
    queryFn: async () => {
      const res = await fetch("/api/settings/email-accounts/blocklist");
      if (!res.ok) throw new Error("Failed to fetch blocklist");
      const json = await res.json();
      return json.data as EmailBlocklistEntry[];
    },
  });

  const addMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/settings/email-accounts/blocklist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: newType, value: newValue }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error?.message ?? "Failed to add");
      }
    },
    onSuccess: () => {
      toast.success("Added to blocklist");
      setNewValue("");
      queryClient.invalidateQueries({ queryKey: ["email-blocklist"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Failed to add");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/settings/email-accounts/blocklist?id=${id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Failed to delete");
    },
    onSuccess: () => {
      toast.success("Removed from blocklist");
      queryClient.invalidateQueries({ queryKey: ["email-blocklist"] });
    },
  });

  const entries = data ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-medium text-[var(--text-primary)]">Blocklist</h3>
        <p className="text-xs text-[var(--text-secondary)]">
          Emails from blocked addresses or domains will be ignored.
        </p>
      </div>

      {/* Add new entry */}
      <div className="flex items-center gap-2">
        <select
          value={newType}
          onChange={(e) => setNewType(e.target.value as "email" | "domain")}
          className="h-9 rounded-md border border-[var(--border-input)] bg-transparent px-2 text-sm text-[var(--text-primary)]"
        >
          <option value="email">Email</option>
          <option value="domain">Domain</option>
        </select>
        <input
          type="text"
          value={newValue}
          onChange={(e) => setNewValue(e.target.value)}
          placeholder={newType === "email" ? "user@example.com" : "example.com"}
          className="h-9 flex-1 rounded-md border border-[var(--border-input)] bg-transparent px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          onKeyDown={(e) => {
            if (e.key === "Enter" && newValue.trim()) {
              addMutation.mutate();
            }
          }}
        />
        <Button
          size="sm"
          onClick={() => addMutation.mutate()}
          disabled={!newValue.trim() || addMutation.isPending}
        >
          <Plus className="mr-1 size-3.5" />
          Add
        </Button>
      </div>

      {/* Entries list */}
      {isLoading ? (
        <div className="animate-pulse space-y-2">
          <div className="h-10 rounded bg-white/5 dark:bg-white/5" />
          <div className="h-10 rounded bg-white/5 dark:bg-white/5" />
        </div>
      ) : entries.length === 0 ? (
        <p className="text-xs text-[var(--text-secondary)]">No blocked entries.</p>
      ) : (
        <div className="space-y-1">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className="flex items-center justify-between rounded-md border border-[var(--border-input)] px-3 py-2"
            >
              <div className="flex items-center gap-2">
                <span className="rounded bg-white/10 dark:bg-white/10 px-1.5 py-0.5 text-[10px] font-medium uppercase text-[var(--text-secondary)]">
                  {entry.type}
                </span>
                <span className="text-sm text-[var(--text-primary)]">{entry.value}</span>
              </div>
              <button
                type="button"
                onClick={() => deleteMutation.mutate(entry.id)}
                disabled={deleteMutation.isPending}
                className="rounded-md p-1 text-[var(--text-secondary)] hover:text-red-400 transition-colors"
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
