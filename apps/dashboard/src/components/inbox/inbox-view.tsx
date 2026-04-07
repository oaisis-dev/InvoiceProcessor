"use client";

import { useCallback, useEffect, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useHotkeys } from "react-hotkeys-hook";
import { useInboxParams } from "@/hooks/use-inbox-params";
import { useInboxFilterParams } from "@/hooks/use-inbox-filter-params";
import { useInboxStore } from "@/store/inbox";
import { useEmailIngestions } from "@/hooks/use-email-ingestions";
import { InboxItem } from "./inbox-item";
import { InboxDetails } from "./inbox-details";
import { InboxEmpty } from "./inbox-empty";
import type { EmailIngestionWithAttachments } from "@/types/database";

const ITEM_HEIGHT = 90;
const ITEM_GAP = 16;

interface InboxViewProps {
  hasAccounts: boolean;
}

export function InboxView({ hasAccounts }: InboxViewProps) {
  const queryClient = useQueryClient();
  const parentRef = useRef<HTMLDivElement>(null);
  const { params, setParams } = useInboxParams();
  const { params: filterParams, setParams: setFilterParams, hasFilter } = useInboxFilterParams();
  const {
    selectedIds,
    lastClickedIndex,
    toggleSelection,
    selectRange,
    clearSelection,
    setLastClickedIndex,
  } = useInboxStore();

  const { newEmails, updatedIds, clearNew, clearUpdated } = useEmailIngestions();

  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    refetch,
  } = useInfiniteQuery({
    queryKey: ["inbox", filterParams.q, filterParams.status, filterParams.tab, params.sort, params.order],
    queryFn: async ({ pageParam }) => {
      const searchParams = new URLSearchParams();
      if (filterParams.q) searchParams.set("q", filterParams.q);
      if (filterParams.status) searchParams.set("status", filterParams.status);
      if (filterParams.tab) searchParams.set("tab", filterParams.tab);
      if (params.sort) searchParams.set("sort", params.sort);
      if (params.order) searchParams.set("order", params.order);
      if (pageParam) searchParams.set("cursor", pageParam);
      searchParams.set("pageSize", "30");

      const res = await fetch(`/api/inbox?${searchParams.toString()}`);
      if (!res.ok) throw new Error("Failed to fetch inbox");
      return res.json() as Promise<{
        data: EmailIngestionWithAttachments[];
        nextCursor: string | null;
      }>;
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    initialPageParam: undefined as string | undefined,
  });

  const allItems = data?.pages.flatMap((page) => page.data) ?? [];

  useEffect(() => {
    if (newEmails.length > 0 || updatedIds.size > 0) {
      refetch();
      clearNew();
      clearUpdated();
    }
  }, [newEmails.length, updatedIds.size, refetch, clearNew, clearUpdated]);

  const virtualizer = useVirtualizer({
    count: allItems.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ITEM_HEIGHT + ITEM_GAP,
    overscan: 10,
  });

  useEffect(() => {
    const items = virtualizer.getVirtualItems();
    const lastItem = items[items.length - 1];
    if (!lastItem) return;
    if (lastItem.index >= allItems.length - 5 && hasNextPage && !isFetchingNextPage) {
      fetchNextPage();
    }
  }, [virtualizer.getVirtualItems(), allItems.length, hasNextPage, isFetchingNextPage, fetchNextPage]);

  useEffect(() => {
    if (!params.inboxId && allItems.length > 0) {
      setParams({ inboxId: allItems[0]!.id });
    }
  }, [allItems.length, params.inboxId, setParams]);

  const handleItemClick = useCallback(
    (item: EmailIngestionWithAttachments, index: number, e: React.MouseEvent) => {
      if (e.metaKey || e.ctrlKey) {
        toggleSelection(item.id);
        setLastClickedIndex(index);
        return;
      }

      if (e.shiftKey && lastClickedIndex !== null) {
        selectRange(lastClickedIndex, index, allItems);
        return;
      }

      if (Object.keys(selectedIds).length > 0) {
        clearSelection();
      }
      setParams({ inboxId: item.id });
      setLastClickedIndex(index);
    },
    [
      toggleSelection,
      selectRange,
      clearSelection,
      setParams,
      setLastClickedIndex,
      lastClickedIndex,
      selectedIds,
      allItems,
    ],
  );

  const currentIndex = allItems.findIndex((item) => item.id === params.inboxId);

  useHotkeys(
    "up",
    (e) => {
      e.preventDefault();
      if (currentIndex > 0) {
        setParams({ inboxId: allItems[currentIndex - 1]!.id });
        virtualizer.scrollToIndex(currentIndex - 1, { align: "auto" });
      }
    },
    { enableOnFormTags: false },
    [currentIndex, allItems],
  );

  useHotkeys(
    "down",
    (e) => {
      e.preventDefault();
      if (currentIndex < allItems.length - 1) {
        setParams({ inboxId: allItems[currentIndex + 1]!.id });
        virtualizer.scrollToIndex(currentIndex + 1, { align: "auto" });
      }
    },
    { enableOnFormTags: false },
    [currentIndex, allItems],
  );

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="size-6 animate-spin rounded-full border-2 border-white/30 border-t-white/80" />
      </div>
    );
  }

  if (allItems.length === 0) {
    if (!hasAccounts && !hasFilter) {
      return <InboxEmpty variant="no-accounts" />;
    }
    if (hasFilter) {
      return (
        <InboxEmpty
          variant="no-results"
          onClearFilters={() =>
            setFilterParams({ q: null, status: null, tab: null })
          }
        />
      );
    }
    if (filterParams.tab === "other") {
      return <InboxEmpty variant="other-empty" />;
    }
    return <InboxEmpty variant="connected-empty" />;
  }

  return (
    <div className="flex flex-1 min-h-0 gap-8 px-0">
      {/* Left pane - Invoice list */}
      <div className="flex-1 min-w-0">
        <div
          ref={parentRef}
          className="h-full overflow-y-auto scrollbar-hide"
        >
          <div
            style={{
              height: `${virtualizer.getTotalSize()}px`,
              width: "100%",
              position: "relative",
            }}
          >
            {virtualizer.getVirtualItems().map((virtualItem) => {
              const item = allItems[virtualItem.index]!;
              return (
                <div
                  key={item.id}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: `${ITEM_HEIGHT}px`,
                    transform: `translateY(${virtualItem.start}px)`,
                    contain: "layout style paint",
                  }}
                >
                  <InboxItem
                    item={item}
                    isSelected={params.inboxId === item.id}
                    isBulkSelected={!!selectedIds[item.id]}
                    onClick={(e) => handleItemClick(item, virtualItem.index, e)}
                  />
                </div>
              );
            })}
          </div>

          {isFetchingNextPage && (
            <div className="flex justify-center py-4">
              <div className="size-5 animate-spin rounded-full border-2 border-white/30 border-t-white/80" />
            </div>
          )}
        </div>
      </div>

      {/* Right pane - Details/preview */}
      <InboxDetails
        itemId={params.inboxId ?? undefined}
        onClose={() => setParams({ inboxId: null })}
        onDeleted={() => {
          if (currentIndex < allItems.length - 1) {
            setParams({ inboxId: allItems[currentIndex + 1]!.id });
          } else if (currentIndex > 0) {
            setParams({ inboxId: allItems[currentIndex - 1]!.id });
          } else {
            setParams({ inboxId: null });
          }
        }}
      />
    </div>
  );
}
