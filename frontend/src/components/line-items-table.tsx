"use client";

import { useState, useCallback } from "react";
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
import { formatCurrency } from "@/lib/format";
import type { InvoiceLineItem } from "@/types/database";

interface LineItemsTableProps {
  lineItems: InvoiceLineItem[];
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
  return {
    id: `new-${Date.now()}-${sortOrder}`,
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
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

export function LineItemsTable({ lineItems, onUpdate }: LineItemsTableProps) {
  const [items, setItems] = useState<InvoiceLineItem[]>(lineItems);
  const [editingCell, setEditingCell] = useState<EditingCell | null>(null);
  const [editValue, setEditValue] = useState<string>("");

  const startEditing = useCallback(
    (rowIndex: number, field: EditableLineItemField) => {
      const rawValue = getCellRawValue(items[rowIndex]!, field);
      setEditingCell({ rowIndex, field });
      setEditValue(rawValue);
    },
    [items]
  );

  const commitEdit = useCallback(() => {
    if (!editingCell) return;

    const { rowIndex, field } = editingCell;
    const item = items[rowIndex];
    if (!item) return;

    const updatedItem = { ...item };

    if (field === "quantity" || field === "unit_price" || field === "extended_price" || field === "account") {
      const parsed = editValue ? parseFloat(editValue) : null;
      (updatedItem as Record<string, unknown>)[field] = parsed;
    } else {
      (updatedItem as Record<string, unknown>)[field] = editValue || null;
    }

    const updated = items.map((it, i) => (i === rowIndex ? updatedItem : it));
    setItems(updated);
    onUpdate(updated);
    setEditingCell(null);
    setEditValue("");
  }, [editingCell, editValue, items, onUpdate]);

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
    [commitEdit, cancelEdit]
  );

  const addRow = useCallback(() => {
    const invoiceId = items[0]?.invoice_id ?? "";
    const maxSort = items.reduce((max, it) => Math.max(max, it.sort_order), 0);
    const newItem = createEmptyLineItem(invoiceId, maxSort + 1);
    const updated = [...items, newItem];
    setItems(updated);
    onUpdate(updated);
  }, [items, onUpdate]);

  const deleteRow = useCallback(
    (rowIndex: number) => {
      const updated = items.filter((_, i) => i !== rowIndex);
      // Recompute sort_order
      const renumbered = updated.map((it, i) => ({
        ...it,
        sort_order: i + 1,
      }));
      setItems(renumbered);
      onUpdate(renumbered);
    },
    [items, onUpdate]
  );

  const computedTotal = items.reduce(
    (sum, item) => sum + (item.extended_price ?? 0),
    0
  );

  const columns: { field: EditableLineItemField; label: string; align: "left" | "right"; width: string }[] = [
    { field: "quantity", label: "Qty", align: "right", width: "w-16" },
    { field: "description", label: "Description", align: "left", width: "min-w-[180px]" },
    { field: "unit_price", label: "Unit Price", align: "right", width: "w-24" },
    { field: "extended_price", label: "Ext. Price", align: "right", width: "w-24" },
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
              ({items.length})
            </span>
          </h3>
          <Button variant="outline" size="sm" onClick={addRow}>
            <Plus className="size-4" />
            Add Row
          </Button>
        </div>
      </GlassCardHeader>
      <GlassCardContent>
        {items.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
            <p className="text-sm font-medium">No line items</p>
            <p className="text-xs">Click &quot;Add Row&quot; to add line items manually.</p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">#</TableHead>
                {columns.map((col) => (
                  <TableHead
                    key={col.field}
                    className={`${col.width} ${col.align === "right" ? "text-right" : ""}`}
                  >
                    {col.label}
                  </TableHead>
                ))}
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item, rowIndex) => (
                <TableRow key={item.id}>
                  <TableCell className="text-muted-foreground">
                    {item.sort_order}
                  </TableCell>
                  {columns.map((col) => {
                    const isEditing =
                      editingCell?.rowIndex === rowIndex &&
                      editingCell?.field === col.field;

                    return (
                      <TableCell
                        key={col.field}
                        className={`${col.width} ${col.align === "right" ? "text-right" : ""} cursor-pointer`}
                        onClick={() => {
                          if (!isEditing) {
                            startEditing(rowIndex, col.field);
                          }
                        }}
                      >
                        {isEditing ? (
                          <Input
                            type={
                              col.field === "quantity" ||
                              col.field === "unit_price" ||
                              col.field === "extended_price" ||
                              col.field === "account"
                                ? "number"
                                : "text"
                            }
                            step={
                              col.field === "unit_price" || col.field === "extended_price"
                                ? "0.01"
                                : col.field === "quantity"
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
                            {getCellDisplayValue(item, col.field) || (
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
              ))}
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
