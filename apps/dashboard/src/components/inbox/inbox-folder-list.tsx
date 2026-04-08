"use client";

import { Folder } from "lucide-react";
import { formatCurrency } from "@/lib/format";
import type { FolderGroup } from "@/hooks/use-inbox-grouping";

interface InboxFolderListProps {
  groups: FolderGroup[];
  onSelectFolder: (key: string) => void;
}

export function InboxFolderList({ groups, onSelectFolder }: InboxFolderListProps) {
  if (groups.length === 0) {
    return (
      <div className="flex h-full items-center justify-center">
        <p className="text-sm text-muted-foreground/50">No folders</p>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto scrollbar-hide">
      <div className="flex flex-col">
        {groups.map((group) => (
          <button
            key={group.key}
            type="button"
            onClick={() => onSelectFolder(group.key)}
            className="flex items-center gap-3 w-full px-4 h-[52px] text-left text-sm border-b border-border bg-background hover:bg-accent/50 transition-colors"
          >
            <Folder className="size-5 text-muted-foreground/70 shrink-0 fill-muted-foreground/20" />
            <span className="font-medium text-foreground truncate flex-1">
              {group.label}
            </span>
            <span className="text-xs text-muted-foreground shrink-0 tabular-nums">
              {group.count}
            </span>
            <span className="text-xs text-muted-foreground shrink-0 tabular-nums w-20 text-right">
              {group.totalAmount > 0 ? formatCurrency(group.totalAmount, group.currency) : ""}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
