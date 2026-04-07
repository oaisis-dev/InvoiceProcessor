"use client";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useInboxParams } from "@/hooks/use-inbox-params";

export function InboxOrdering() {
  const { params, setParams } = useInboxParams();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M3 4.5h9M3 8h6M3 11.5h3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuCheckboxItem
          checked={params.sort === "date" && params.order === "asc"}
          onCheckedChange={() => setParams({ sort: "date", order: "asc" })}
        >
          Most recent
        </DropdownMenuCheckboxItem>

        <DropdownMenuCheckboxItem
          checked={params.sort === "date" && params.order === "desc"}
          onCheckedChange={() => setParams({ sort: "date", order: "desc" })}
        >
          Oldest first
        </DropdownMenuCheckboxItem>

        <DropdownMenuCheckboxItem
          checked={params.sort === "alphabetical"}
          onCheckedChange={() =>
            setParams({ sort: "alphabetical", order: "asc" })
          }
        >
          Alphabetically
        </DropdownMenuCheckboxItem>

        <DropdownMenuCheckboxItem
          checked={params.sort === "document_date" && params.order === "desc"}
          onCheckedChange={() =>
            setParams({ sort: "document_date", order: "desc" })
          }
        >
          Document date (newest first)
        </DropdownMenuCheckboxItem>

        <DropdownMenuCheckboxItem
          checked={params.sort === "document_date" && params.order === "asc"}
          onCheckedChange={() =>
            setParams({ sort: "document_date", order: "asc" })
          }
        >
          Document date (oldest first)
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
