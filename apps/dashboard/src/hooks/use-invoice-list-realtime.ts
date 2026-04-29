"use client";

import { useEffect, useRef } from "react";
import { useSupabase } from "@/hooks/use-supabase";

/**
 * Subscribe to INSERT + UPDATE on `invoices` for the current org and call
 * `onChange` whenever something lands. The pipeline emits a burst of UPDATEs
 * per invoice (Queued → Processing → Ready for review, plus progress writes),
 * so calls are coalesced behind a short trailing debounce — one
 * `router.refresh()` per burst is enough to repaint the server-rendered list.
 *
 * RLS scopes the realtime payloads to the authenticated user's org, so we
 * can subscribe with no additional filter.
 */
export function useInvoiceListRealtime(onChange: () => void, debounceMs = 500) {
  const supabase = useSupabase();
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        onChangeRef.current();
      }, debounceMs);
    };

    const channel = supabase
      .channel("invoice-list-realtime")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "invoices" },
        schedule,
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "invoices" },
        schedule,
      )
      .subscribe();

    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [supabase, debounceMs]);
}
