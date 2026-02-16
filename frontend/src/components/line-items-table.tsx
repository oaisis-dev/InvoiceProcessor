"use client";

import { useCallback, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import {
  GlassCard,
  GlassCardHeader,
  GlassCardContent,
} from "@/components/ui/glass-card";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/format";
import type { InvoiceLineItem } from "@/types/database";

interface LineItemsTableProps {
  invoiceId: string;
  lineItems: InvoiceLineItem[];
  dirtyRowIds: Set<string>;
  onUpdate: (items: InvoiceLineItem[]) => void;
}

type EditableLineItemField =
  | "quantity"
  | "description"
  | "unit_price"
  | "extended_price"
  | "category"
  | "account";

interface EditingCell {
  rowIndex: number;
  field: EditableLineItemField;
}

function getCellDisplayValue(
  item: InvoiceLineItem,
  field: EditableLineItemField
): string {
  const value = item[field];
  if (value == null) return "";
  if (field === "unit_price" || field === "extended_price") {
    return formatCurrency(value as number);
  }
  return String(value);
}

function getCellRawValue(
  item: InvoiceLineItem,
  field: EditableLineItemField
): string {
  const value = item[field];
  if (value == null) return "";
  return String(value);
}

function createEmptyLineItem(invoiceId: string, sortOrder: number): InvoiceLineItem {
  const now = new Date().toISOString();

  return {
    id: `new-${crypto.randomUUID()}`,
    invoice_id: invoiceId,
    sort_order: sortOrder,
    quantity: null,
    size: null,
    unit: null,
    description: null,
    item_code: null,
    unit_price: null,
    extended_price: null,
    category: null,
    account: null,
    sub_account: null,
    extra: {},
    created_at: now,
    updated_at: now,
  };
}

export function LineItemsTable({
  invoiceId,
  lineItems,
  dirtyRowIds,
  onUpdate,
}: LineItemsTableProps) {
  const [editingCell, setEditingCell] = useState<EditingCell | null>(null);
  const [editValue, setEditValue] = useState<string>("");

  const startEditing = useCallback(
    (rowIndex: number, field: EditableLineItemField) => {
      const rawValue = getCellRawValue(lineItems[rowIndex]!, field);
      setEditingCell({ rowIndex, field });
      setEditValue(rawValue);
    },
    [lineItems]
  );

  const commitEdit = useCallback(() => {
    if (!editingCell) return;

    const { rowIndex, field } = editingCell;
    const item = lineItems[rowIndex];
    if (!item) return;

    const updatedItem = { ...item };

    if (
      field === "quantity"
      || field === "unit_price"
      || field === "extended_price"
      || field === "account"
    ) {
      const parsed = editValue ? parseFloat(editValue) : null;
      (updatedItem as Record<string, unknown>)[field] = parsed;
    } else {
      (updatedItem as Record<string, unknown>)[field] = editValue || null;
    }

    const updated = lineItems.map((it, index) =>
      index === rowIndex ? updatedItem : it
    );

    onUpdate(updated);
    setEditingCell(null);
    setEditValue("");
  }, [editValue, editingCell, lineItems, onUpdate]);

  const cancelEdit = useCallback(() => {
    setEditingCell(null);
    setEditValue("");
  }, []);

  const handleCellKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        e.preventDefault();
        commitEdit();
      } else if (e.key === "Escape") {
        cancelEdit();
      }
    },
    [cancelEdit, commitEdit]
  );

  const addRow = useCallback(() => {
    const maxSort = lineItems.reduce(
      (max, item) => Math.max(max, item.sort_order),
      0
    );
    const newItem = createEmptyLineItem(invoiceId, maxSort + 1);
    onUpdate([...lineItems, newItem]);
  }, [invoiceId, lineItems, onUpdate]);

  const deleteRow = useCallback(
    (rowIndex: number) => {
      const updated = lineItems.filter((_, index) => index !== rowIndex);
      const renumbered = updated.map((item, index) => ({
        ...item,
        sort_order: index + 1,
      }));
      onUpdate(renumbered);
    },
    [lineItems, onUpdate]
  );

  const computedTotal = useMemo(
    () => lineItems.reduce((sum, item) => sum + (item.extended_price ?? 0), 0),
    [lineItems]
  );

  const columns: {
    field: EditableLineItemField;
    label: string;
    align: "left" | "right";
    width: string;
  }[] = [
    { field: "quantity", label: "Qty", align: "right", width: "w-16" },
    {
      field: "description",
      label: "Description",
      align: "left",
      width: "min-w-[180px]",
    },
    {
      field: "unit_price",
      label: "Unit Price",
      align: "right",
      width: "w-24",
    },
    {
      field: "extended_price",
      label: "Ext. Price",
      align: "right",
      width: "w-24",
    },
    { field: "category", label: "Category", align: "left", width: "w-28" },
    { field: "account", label: "Account", align: "right", width: "w-20" },
  ];

  return (
    <GlassCard>
      <GlassCardHeader>
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-foreground">
            Line Items
            <span className="ml-2 text-sm font-normal text-muted-foreground">
              ({lineItems.length})
            </span>
            {dirtyRowIds.size > 0 && (
              <span className="ml-2 text-xs font-medium text-amber-700">
                {dirtyRowIds.size} unsaved row{dirtyRowIds.size === 1 ? "" : "s"}
              </span>
            )}
          </h3>
          <Button variant="outline" size="sm" onClick={addRow}>
            <Plus className="size-4" />
            Add Row
          </Button>
        </div>
      </GlassCardHeader>
      <GlassCardContent>
        {lineItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
            <p className="text-sm font-medium">No line items</p>
            <p className="text-xs">Click &quot;Add Row&quot; to add line items manually.</p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12">#</TableHead>
                {columns.map((column) => (
                  <TableHead
                    key={column.field}
                    className={cn(
                      column.width,
                      column.align === "right" && "text-right"
                    )}
                  >
                    {column.label}
                  </TableHead>
                ))}
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {lineItems.map((item, rowIndex) => {
                const isDirtyRow = dirtyRowIds.has(item.id);

                return (
                  <TableRow key={item.id} className={cn(isDirtyRow && "bg-amber-50/50")}> 
                    <TableCell className="text-muted-foreground">
                      <div className="flex items-center gap-1.5">
                        <span>{item.sort_order}</span>
                        {isDirtyRow && (
                          <span
                            className="inline-flex h-2 w-2 rounded-full bg-amber-500"
                            aria-label="Unsaved row"
                            title="Unsaved row"
                          />
                        )}
                      </div>
                    </TableCell>
                    {columns.map((column) => {
                      const isEditing =
                        editingCell?.rowIndex === rowIndex
                        && editingCell.field === column.field;

                      return (
                        <TableCell
                          key={column.field}
                          className={cn(
                            column.width,
                            column.align === "right" && "text-right",
                            "cursor-pointer"
                          )}
                          onClick={() => {
                            if (!isEditing) {
                              startEditing(rowIndex, column.field);
                            }
                          }}
                        >
                          {isEditing ? (
                            <Input
                              type={
                                column.field === "quantity"
                                || column.field === "unit_price"
                                || column.field === "extended_price"
                                || column.field === "account"
                                  ? "number"
                                  : "text"
                              }
                              step={
                                column.field === "unit_price"
                                || column.field === "extended_price"
                                  ? "0.01"
                                  : column.field === "quantity"
                                    ? "0.001"
                                    : undefined
                              }
                              value={editValue}
                              onChange={(e) => setEditValue(e.target.value)}
                              onBlur={commitEdit}
                              onKeyDown={handleCellKeyDown}
                              className="h-7 text-xs"
                              autoFocus
                            />
                          ) : (
                            <span className="text-sm">
                              {getCellDisplayValue(item, column.field) || (
                                <span className="text-muted-foreground/50">--</span>
                              )}
                            </span>
                          )}
                        </TableCell>
                      );
                    })}
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => deleteRow(rowIndex)}
                        aria-label={`Delete row ${item.sort_order}`}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={4} className="text-right font-semibold">
                  Total
                </TableCell>
                <TableCell className="text-right font-semibold">
                  {formatCurrency(computedTotal)}
                </TableCell>
                <TableCell colSpan={3} />
              </TableRow>
            </TableFooter>
          </Table>
        )}
      </GlassCardContent>
    </GlassCard>
  );
}
