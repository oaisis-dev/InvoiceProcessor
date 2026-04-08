"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useHotkeys } from "react-hotkeys-hook";
import { ChevronLeft } from "lucide-react";
import { useInboxParams } from "@/hooks/use-inbox-params";
import { useInboxFilterParams } from "@/hooks/use-inbox-filter-params";
import { useInboxStore } from "@/store/inbox";
import { useEmailIngestions } from "@/hooks/use-email-ingestions";
import { useInboxGrouping } from "@/hooks/use-inbox-grouping";
import { InboxItem, type InboxInvoiceItem } from "./inbox-item";
import { InboxDetails } from "./inbox-details";
import { InboxEmpty } from "./inbox-empty";
import { InboxFolderList } from "./inbox-folder-list";

const ITEM_HEIGHT = 88;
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

  const isFoldersTab = filterParams.tab === "folders";
  const activeGroupBy = isFoldersTab ? (filterParams.groupBy ?? "vendor") : null;
  const activeFolder = isFoldersTab ? filterParams.folder : null;

  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    refetch,
  } = useInfiniteQuery({
    // In folders mode, skip server-side search — filter client-side for instant results
    queryKey: ["inbox-invoices", isFoldersTab ? null : filterParams.q, filterParams.tab, params.sort, params.order],
    queryFn: async ({ pageParam }) => {
      const searchParams = new URLSearchParams();
      if (!isFoldersTab && filterParams.q) searchParams.set("q", filterParams.q);
      if (params.sort) searchParams.set("sort", params.sort);
      if (params.order) searchParams.set("order", params.order);
      if (pageParam) searchParams.set("cursor", pageParam);
      searchParams.set("pageSize", "30");

      const res = await fetch(`/api/inbox/invoices?${searchParams.toString()}`);
      if (!res.ok) throw new Error("Failed to fetch inbox");
      return res.json() as Promise<{
        data: InboxInvoiceItem[];
        nextCursor: string | null;
      }>;
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    initialPageParam: undefined as string | undefined,
  });

  const allItems = data?.pages.flatMap((page) => page.data) ?? [];

  // When in folders mode, eagerly fetch all pages so folder counts are accurate
  useEffect(() => {
    if (isFoldersTab && hasNextPage && !isFetchingNextPage) {
      fetchNextPage();
    }
  }, [isFoldersTab, hasNextPage, isFetchingNextPage, fetchNextPage]);

  useEffect(() => {
    if (newEmails.length > 0 || updatedIds.size > 0) {
      refetch();
      clearNew();
      clearUpdated();
    }
  }, [newEmails.length, updatedIds.size, refetch, clearNew, clearUpdated]);

  // Grouping + client-side search filtering for folders
  const allGroups = useInboxGrouping(allItems, activeGroupBy);
  const groups = useMemo(() => {
    if (!filterParams.q || !isFoldersTab) return allGroups;
    const q = filterParams.q.toLowerCase();
    return allGroups.filter((g) => g.label.toLowerCase().includes(q));
  }, [allGroups, filterParams.q, isFoldersTab]);
  const activeGroup = useMemo(
    () => (activeFolder ? allGroups.find((g) => g.key === activeFolder) : null),
    [allGroups, activeFolder],
  );

  // Visible items: either all items (flat view) or filtered by active folder
  const visibleItems = useMemo(() => {
    if (!isFoldersTab) return allItems;
    if (!activeFolder) return []; // showing folder list, not items
    return activeGroup?.items ?? [];
  }, [isFoldersTab, activeFolder, activeGroup, allItems]);

  const showFolderList = isFoldersTab && !activeFolder;

  const virtualizer = useVirtualizer({
    count: visibleItems.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ITEM_HEIGHT + ITEM_GAP,
    overscan: 10,
  });

  useEffect(() => {
    const items = virtualizer.getVirtualItems();
    const lastItem = items[items.length - 1];
    if (!lastItem || showFolderList) return;
    if (lastItem.index >= visibleItems.length - 5 && hasNextPage && !isFetchingNextPage) {
      fetchNextPage();
    }
  }, [virtualizer.getVirtualItems(), visibleItems.length, hasNextPage, isFetchingNextPage, fetchNextPage, showFolderList]);

  useEffect(() => {
    if (!showFolderList && !params.inboxId && visibleItems.length > 0) {
      setParams({ inboxId: visibleItems[0]!.id });
    }
  }, [visibleItems.length, params.inboxId, setParams, showFolderList]);

  const handleItemClick = useCallback(
    (item: InboxInvoiceItem, index: number, e: React.MouseEvent) => {
      if (e.metaKey || e.ctrlKey) {
        toggleSelection(item.id);
        setLastClickedIndex(index);
        return;
      }

      if (e.shiftKey && lastClickedIndex !== null) {
        selectRange(lastClickedIndex, index, visibleItems);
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
      visibleItems,
    ],
  );

  const handleSelectFolder = useCallback(
    (key: string) => {
      setFilterParams({ folder: key });
      const group = groups.find((g) => g.key === key);
      if (group?.items[0]) {
        setParams({ inboxId: group.items[0].id });
      }
    },
    [groups, setFilterParams, setParams],
  );

  const currentIndex = visibleItems.findIndex((item) => item.id === params.inboxId);

  useHotkeys(
    "up",
    (e) => {
      e.preventDefault();
      if (showFolderList || currentIndex <= 0) return;
      setParams({ inboxId: visibleItems[currentIndex - 1]!.id });
      virtualizer.scrollToIndex(currentIndex - 1, { align: "auto" });
    },
    { enableOnFormTags: false },
    [currentIndex, visibleItems, showFolderList],
  );

  useHotkeys(
    "down",
    (e) => {
      e.preventDefault();
      if (showFolderList || currentIndex >= visibleItems.length - 1) return;
      setParams({ inboxId: visibleItems[currentIndex + 1]!.id });
      virtualizer.scrollToIndex(currentIndex + 1, { align: "auto" });
    },
    { enableOnFormTags: false },
    [currentIndex, visibleItems, showFolderList],
  );

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="size-6 animate-spin rounded-full border-2 border-foreground/20 border-t-foreground/60" />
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
            setFilterParams({ q: null, tab: null, groupBy: null, folder: null })
          }
        />
      );
    }
    return <InboxEmpty variant="connected-empty" />;
  }

  return (
    <div className="flex flex-1 min-h-0 gap-8">
      {/* Left pane */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Back button when inside a folder */}
        {activeFolder && activeGroup && (
          <button
            type="button"
            onClick={() => setFilterParams({ folder: null })}
            className="flex items-center gap-1.5 px-1 py-2 text-sm text-muted-foreground hover:text-foreground shrink-0"
          >
            <ChevronLeft className="size-4" />
            <span className="font-medium">{activeGroup.label}</span>
            <span className="text-muted-foreground/60">({activeGroup.count})</span>
          </button>
        )}

        {showFolderList ? (
          <InboxFolderList
            groups={groups}
            onSelectFolder={handleSelectFolder}
          />
        ) : (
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
                const item = visibleItems[virtualItem.index]!;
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
                <div className="size-5 animate-spin rounded-full border-2 border-foreground/20 border-t-foreground/60" />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right pane - Details/preview */}
      {!showFolderList && (
        <InboxDetails
          itemId={params.inboxId ?? undefined}
          onClose={() => setParams({ inboxId: null })}
          onDeleted={() => {
            if (currentIndex < visibleItems.length - 1) {
              setParams({ inboxId: visibleItems[currentIndex + 1]!.id });
            } else if (currentIndex > 0) {
              setParams({ inboxId: visibleItems[currentIndex - 1]!.id });
            } else {
              // Last item in folder deleted — go back to folder list
              if (activeFolder) {
                setFilterParams({ folder: null });
              }
              setParams({ inboxId: null });
            }
          }}
        />
      )}
    </div>
  );
}
