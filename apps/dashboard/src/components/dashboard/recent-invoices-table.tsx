"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  GripVertical,
  MoreHorizontal,
} from "lucide-react";
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
} from "@tanstack/react-table";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { SourceBadge } from "@/components/invoice/source-badge";
import { formatCurrency, formatDate } from "@/lib/format";
import { formatStatusLabel, statusToVariant } from "@/lib/invoice/invoice-status";
import { cn } from "@/lib/utils";
import type { Invoice } from "@/types/database";

const ROWS_PER_PAGE_OPTIONS = [10, 20, 30, 40, 50] as const;

interface RecentInvoicesTableProps {
  invoices: Invoice[];
}

// Simple checkbox primitive (no @radix-ui/react-checkbox installed).
function Checkbox({
  checked,
  onCheckedChange,
  indeterminate,
  ariaLabel,
}: {
  checked: boolean;
  onCheckedChange: (value: boolean) => void;
  indeterminate?: boolean;
  ariaLabel: string;
}) {
  const ref = React.useRef<HTMLInputElement | null>(null);
  React.useEffect(() => {
    if (ref.current) {
      ref.current.indeterminate = Boolean(indeterminate);
    }
  }, [indeterminate]);

  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={ariaLabel}
      checked={checked}
      onChange={(event) => onCheckedChange(event.target.checked)}
      onClick={(event) => event.stopPropagation()}
      className="size-4 shrink-0 cursor-pointer rounded border border-border-input bg-white/60 accent-primary"
    />
  );
}

export function RecentInvoicesTable({ invoices }: RecentInvoicesTableProps) {
  const router = useRouter();
  const [rowSelection, setRowSelection] = React.useState<RowSelectionState>({});
  const [pageSize, setPageSize] = React.useState<number>(10);

  const columns = React.useMemo<ColumnDef<Invoice>[]>(
    () => [
      {
        id: "drag",
        header: () => null,
        cell: () => (
          <span
            className="flex size-7 items-center justify-center text-text-secondary"
            aria-hidden="true"
          >
            <GripVertical className="size-4" />
          </span>
        ),
        size: 32,
      },
      {
        id: "select",
        header: ({ table }) => (
          <Checkbox
            ariaLabel="Select all rows"
            checked={table.getIsAllRowsSelected()}
            indeterminate={
              table.getIsSomeRowsSelected() && !table.getIsAllRowsSelected()
            }
            onCheckedChange={(value) =>
              table.toggleAllRowsSelected(Boolean(value))
            }
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            ariaLabel={`Select invoice ${row.original.invoice_number ?? row.original.id}`}
            checked={row.getIsSelected()}
            onCheckedChange={(value) => row.toggleSelected(Boolean(value))}
          />
        ),
        size: 32,
      },
      {
        accessorKey: "invoice_number",
        header: "Invoice #",
        cell: ({ row }) => {
          const invoice = row.original;
          return (
            <span className="text-[14px] font-medium text-text-primary">
              {invoice.invoice_number ?? invoice.original_filename}
            </span>
          );
        },
      },
      {
        accessorKey: "vendor_name",
        header: "Vendor",
        cell: ({ row }) => (
          <span className="text-[14px] text-text-primary">
            {row.original.vendor_name ?? "\u2014"}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <StatusBadge variant={statusToVariant(row.original.status)}>
            {formatStatusLabel(row.original.status)}
          </StatusBadge>
        ),
      },
      {
        accessorKey: "total_amount",
        header: () => <div className="text-right">Amount</div>,
        cell: ({ row }) => (
          <div className="text-right text-[14px] font-medium text-text-primary">
            {formatCurrency(row.original.total_amount)}
          </div>
        ),
      },
      {
        accessorKey: "invoice_date",
        header: "Date",
        cell: ({ row }) => (
          <span className="text-[14px] text-text-secondary">
            {formatDate(row.original.invoice_date)}
          </span>
        ),
      },
      {
        accessorKey: "source",
        header: "Source",
        cell: ({ row }) => <SourceBadge source={row.original.source} />,
      },
      {
        id: "actions",
        header: () => null,
        cell: ({ row }) => {
          const invoice = row.original;
          return (
            <div
              className="flex justify-end"
              onClick={(event) => event.stopPropagation()}
            >
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="size-8 p-0"
                    aria-label="Row actions"
                  >
                    <MoreHorizontal className="size-4" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onClick={() => router.push(`/invoices/review?id=${invoice.id}`)}
                  >
                    View
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled>Approve</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled>Export</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
        size: 48,
      },
    ],
    [router]
  );

  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Table API is safe here
  const table = useReactTable({
    data: invoices,
    columns,
    state: { rowSelection },
    onRowSelectionChange: setRowSelection,
    enableRowSelection: true,
    getCoreRowModel: getCoreRowModel(),
  });

  const totalRows = invoices.length;
  const selectedCount = Object.keys(rowSelection).length;

  return (
    <div className="w-full">
      <Table>
        <TableHeader>
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow
              key={headerGroup.id}
              className="border-b border-border-input hover:bg-transparent"
            >
              {headerGroup.headers.map((header) => (
                <TableHead
                  key={header.id}
                  className="text-[14px] font-medium tracking-[-0.15px] text-text-secondary"
                >
                  {header.isPlaceholder
                    ? null
                    : flexRender(
                        header.column.columnDef.header,
                        header.getContext()
                      )}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={columns.length}
                className="h-24 text-center text-[14px] text-text-secondary"
              >
                No results.
              </TableCell>
            </TableRow>
          ) : (
            table.getRowModel().rows.map((row) => (
              <TableRow
                key={row.id}
                data-state={row.getIsSelected() ? "selected" : undefined}
                onClick={() => router.push(`/invoices/review?id=${row.original.id}`)}
                className={cn(
                  "cursor-pointer border-b border-border-table hover:bg-primary-05",
                  row.getIsSelected() && "bg-primary-05"
                )}
              >
                {row.getVisibleCells().map((cell) => (
                  <TableCell key={cell.id}>
                    {flexRender(
                      cell.column.columnDef.cell,
                      cell.getContext()
                    )}
                  </TableCell>
                ))}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>

      <div className="flex flex-col gap-3 px-4 py-3 text-[13px] text-text-secondary sm:flex-row sm:items-center sm:justify-between">
        <div>
          {selectedCount} of {totalRows} row(s) selected.
        </div>
        <div className="flex flex-wrap items-center gap-4 sm:gap-6">
          <div className="flex items-center gap-2">
            <span>Rows per page</span>
            <Select
              value={String(pageSize)}
              onValueChange={(value) => setPageSize(Number(value))}
            >
              <SelectTrigger size="sm" className="h-8 w-[70px]">
                <SelectValue placeholder={String(pageSize)} />
              </SelectTrigger>
              <SelectContent>
                {ROWS_PER_PAGE_OPTIONS.map((option) => (
                  <SelectItem key={option} value={String(option)}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>Page 1 of 1</div>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              className="size-8 p-0"
              disabled
              aria-label="First page"
            >
              <ChevronsLeft className="size-4" aria-hidden="true" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="size-8 p-0"
              disabled
              aria-label="Previous page"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="size-8 p-0"
              disabled
              aria-label="Next page"
            >
              <ChevronRight className="size-4" aria-hidden="true" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="size-8 p-0"
              disabled
              aria-label="Last page"
            >
              <ChevronsRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
