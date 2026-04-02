/**
 * Cross-field consistency validation and automatic fix suggestions.
 *
 * Translated from backend/worker-invoice-processor/src/utils/cross_field_validation.py
 */

import type {
  ConsistencyIssue,
  ConsistencyResult,
  FieldFix,
} from "../domain/models.js";
import { parseAmountOrZero } from "./currency.js";

function safeFloat(value: unknown): number | null {
  if (value == null) return null;
  const f = Number(value);
  return Number.isNaN(f) ? null : f;
}

/**
 * Validate cross-field consistency and suggest fixes.
 *
 * Checks:
 * 1. tax + subtotal ~ total (within rounding tolerance)
 * 2. due_date >= invoice_date
 * 3. line items sum ~ subtotal
 * 4. qty * unit_price ~ extended_price per line item
 */
export function validateInvoiceConsistency(
  invoiceInfo: Record<string, unknown>,
  lineItems: Record<string, unknown>[],
  totalAmount: number | null = null,
  invoiceDate: string | null = null,
  dueDate: string | null = null,
): ConsistencyResult {
  const issues: ConsistencyIssue[] = [];
  const fixes: FieldFix[] = [];

  function itemPrice(item: Record<string, unknown>): number {
    const ep = item.extended_price;
    if (ep != null) return Number(ep);
    const tp = item.total_price;
    if (tp != null) return Number(tp);
    return 0;
  }

  const itemsSum = lineItems
    .filter(
      (item) =>
        item.extended_price != null || item.total_price != null,
    )
    .reduce((sum, item) => sum + itemPrice(item), 0);

  let tax = safeFloat(invoiceInfo.tax);
  if (tax == null) {
    const lineTaxes = lineItems
      .map((item) => safeFloat(item.tax_amount))
      .filter((t): t is number => t != null);
    if (lineTaxes.length > 0) {
      tax = lineTaxes.reduce((a, b) => a + b, 0);
    }
  }

  const freight = parseAmountOrZero(invoiceInfo.freight);
  const shipping = parseAmountOrZero(invoiceInfo.shipping);
  const discount = parseAmountOrZero(invoiceInfo.discount);

  // --- 1. Tax + subtotal vs total ---
  if (totalAmount != null && itemsSum > 0) {
    const computed =
      Math.round(
        (itemsSum + (tax ?? 0) + freight + shipping - discount) * 100,
      ) / 100;
    const diff = Math.abs(totalAmount - computed);

    if (diff > 0.01) {
      issues.push({
        field: "total_amount",
        issue: `Total (${totalAmount.toFixed(2)}) != computed (${computed.toFixed(2)}), diff=${diff.toFixed(2)}`,
        severity: diff > 5.0 ? "error" : "warning",
      });
      if (diff < totalAmount * 0.05) {
        fixes.push({
          field: "total_amount",
          value: computed,
          reason:
            "Computed from line items + tax + freight - discount",
        });
      }
    }
  }

  // Infer tax if missing
  if (
    totalAmount != null &&
    itemsSum > 0 &&
    tax == null &&
    freight === 0 &&
    shipping === 0 &&
    discount === 0
  ) {
    const inferredTax =
      Math.round((totalAmount - itemsSum) * 100) / 100;
    if (inferredTax > 0 && inferredTax < totalAmount * 0.3) {
      fixes.push({
        field: "tax",
        value: inferredTax,
        reason: `Inferred: total (${totalAmount.toFixed(2)}) - subtotal (${itemsSum.toFixed(2)})`,
      });
    }
  }

  // --- 2. Date ordering ---
  if (invoiceDate && dueDate) {
    const invDt = new Date(invoiceDate);
    const dueDt = new Date(dueDate);
    if (
      !Number.isNaN(invDt.getTime()) &&
      !Number.isNaN(dueDt.getTime()) &&
      dueDt < invDt
    ) {
      issues.push({
        field: "due_date",
        issue: `Due date (${dueDate}) is before invoice date (${invoiceDate})`,
        severity: "error",
      });
    }
  }

  // --- 3. Per-line item pricing consistency ---
  for (let idx = 0; idx < lineItems.length; idx++) {
    const item = lineItems[idx]!;
    const qty = safeFloat(item.quantity);
    const up = safeFloat(item.unit_price);
    const ep = safeFloat(item.extended_price ?? item.total_price);

    if (qty != null && up != null && ep != null && qty > 0) {
      const expectedEp = Math.round(qty * up * 100) / 100;
      if (Math.abs(expectedEp - ep) > 0.01) {
        issues.push({
          field: `line_items[${idx}].extended_price`,
          issue: `qty(${qty}) * unit_price(${up}) = ${expectedEp.toFixed(2)} != extended_price(${ep.toFixed(2)})`,
          severity: "warning",
        });
      }
    }
  }

  const hasErrors = issues.some((i) => i.severity === "error");
  return {
    isValid: !hasErrors,
    issues,
    suggestedFixes: fixes,
  };
}

/**
 * Apply suggested fixes to invoice_info dict (non-destructive copy).
 */
export function applyConsistencyFixes(
  invoiceInfo: Record<string, unknown>,
  fixes: FieldFix[],
): Record<string, unknown> {
  const patched = { ...invoiceInfo };
  for (const fix of fixes) {
    const current = patched[fix.field];
    if (current == null || current === 0) {
      patched[fix.field] = fix.value;
    }
  }
  return patched;
}
