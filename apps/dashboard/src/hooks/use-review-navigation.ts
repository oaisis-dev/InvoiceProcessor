"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import type { Invoice } from "@/types/database";

export function useReviewNavigation(
  initialInvoices: Invoice[],
  initialSelectedId?: string
) {
  const [invoices, setInvoices] = useState<Invoice[]>(initialInvoices);
  const [selectedId, setSelectedId] = useState<string | undefined>(
    initialSelectedId ?? initialInvoices[0]?.id
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const onSelectRef = useRef<((id: string) => void) | null>(null);

  // Keep list in sync when initial data changes (e.g. server re-render)
  useEffect(() => {
    setInvoices(initialInvoices);
  }, [initialInvoices]);

  const selectedIndex = invoices.findIndex((inv) => inv.id === selectedId);
  const totalCount = invoices.length;

  const selectInvoice = useCallback((id: string) => {
    setSelectedId(id);
    onSelectRef.current?.(id);
  }, []);

  const goNext = useCallback(() => {
    if (invoices.length === 0) return;
    const currentIndex = invoices.findIndex((inv) => inv.id === selectedId);
    const nextIndex = currentIndex + 1 < invoices.length ? currentIndex + 1 : 0;
    const nextId = invoices[nextIndex]!.id;
    setSelectedId(nextId);
    onSelectRef.current?.(nextId);
  }, [invoices, selectedId]);

  const goPrev = useCallback(() => {
    if (invoices.length === 0) return;
    const currentIndex = invoices.findIndex((inv) => inv.id === selectedId);
    const prevIndex =
      currentIndex - 1 >= 0 ? currentIndex - 1 : invoices.length - 1;
    const prevId = invoices[prevIndex]!.id;
    setSelectedId(prevId);
    onSelectRef.current?.(prevId);
  }, [invoices, selectedId]);

  const refreshList = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const statuses = "ready_for_review,uploaded,queued,processing";
      const res = await fetch(
        `/api/invoices?status=${statuses}&limit=200`
      );
      if (!res.ok) {
        throw new Error(`Failed to refresh invoices: ${res.status}`);
      }
      const json = (await res.json()) as { data: Invoice[]; count: number };
      setInvoices(json.data);

      // If the currently selected invoice is no longer in the list, select the first
      if (
        json.data.length > 0 &&
        !json.data.some((inv) => inv.id === selectedId)
      ) {
        const newId = json.data[0]!.id;
        setSelectedId(newId);
        onSelectRef.current?.(newId);
      } else if (json.data.length === 0) {
        setSelectedId(undefined);
      }
    } finally {
      setIsRefreshing(false);
    }
  }, [selectedId]);

  // Keyboard shortcuts: [ for prev, ] for next
  useHotkeys("[", (e) => {
    e.preventDefault();
    goPrev();
  });

  useHotkeys("]", (e) => {
    e.preventDefault();
    goNext();
  });

  return {
    invoices,
    selectedId,
    selectedIndex,
    totalCount,
    goNext,
    goPrev,
    selectInvoice,
    refreshList,
    isRefreshing,
    /** Set a callback that fires whenever the selected invoice changes via navigation */
    onSelectRef,
  };
}
