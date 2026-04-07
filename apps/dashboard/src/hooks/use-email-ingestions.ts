"use client";

import { useEffect, useCallback, useState } from "react";
import { useSupabase } from "@/hooks/use-supabase";
import type { EmailIngestion } from "@/types/database";

/**
 * Subscribe to real-time INSERT and UPDATE events on the `email_ingestions` table.
 *
 * - `newEmails`: Newly inserted records (for "X new emails" banner).
 * - `updatedIds`: IDs of items whose status changed (trigger refetch).
 * - `clearNew`: Resets the newEmails array.
 * - `clearUpdated`: Resets the updatedIds set.
 */
export function useEmailIngestions() {
  const supabase = useSupabase();
  const [newEmails, setNewEmails] = useState<EmailIngestion[]>([]);
  const [updatedIds, setUpdatedIds] = useState<Set<string>>(new Set());

  const clearNew = useCallback(() => {
    setNewEmails([]);
  }, []);

  const clearUpdated = useCallback(() => {
    setUpdatedIds(new Set());
  }, []);

  useEffect(() => {
    const channel = supabase
      .channel("inbox-realtime")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "email_ingestions",
        },
        (payload: { new: Record<string, unknown> }) => {
          const email = payload.new as unknown as EmailIngestion;
          setNewEmails((prev) => [email, ...prev]);
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "email_ingestions",
        },
        (payload: { new: Record<string, unknown> }) => {
          const updated = payload.new as unknown as EmailIngestion;
          setUpdatedIds((prev) => new Set([...prev, updated.id]));
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase]);

  return { newEmails, updatedIds, clearNew, clearUpdated };
}
