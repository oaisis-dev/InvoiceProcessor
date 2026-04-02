/**
 * Quality scoring for invoice extraction results.
 *
 * Translated from backend/worker-invoice-processor/src/utils/quality.py
 */

import type { QualityScore } from "../domain/models.js";
import { parseAmount, parseAmountOrZero } from "./currency.js";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_CURRENCY_RE = /^[A-Z]{3}$/;

/** Critical fields and their score penalties: [missing, invalid]. */
const CRITICAL_PENALTIES: Record<string, [number, number]> = {
  total_amount: [30, 15],
  vendor_name: [20, 10],
  invoice_number: [10, 5],
  invoice_date: [15, 5],
};

function isValidDate(value: string | null | undefined): boolean {
  if (!value || !ISO_DATE_RE.test(value)) return false;
  const d = new Date(value);
  return !Number.isNaN(d.getTime());
}

function isValidAmount(value: number | null | undefined): boolean {
  if (value == null) return false;
  return value >= 0 && value <= 1_000_000_000_000;
}

function isValidCurrency(value: string | null | undefined): boolean {
  return Boolean(value && ISO_CURRENCY_RE.test(value));
}

export function calculateQualityScore(
  invoiceInfo: Record<string, unknown>,
  vendorInfo: Record<string, unknown>,
  lineItems: Record<string, unknown>[],
  totalAmount: number | null = null,
  vendorName: string | null = null,
  invoiceNumber: string | null = null,
  invoiceDate: string | null = null,
  detectedCurrency: string | null = null,
): QualityScore {
  const issues: string[] = [];
  const missing: string[] = [];
  const invalid: string[] = [];
  let score = 100;

  // --- total_amount ---
  let resolvedTotal = totalAmount;
  if (resolvedTotal == null) {
    const rawTotal = invoiceInfo.total;
    if (rawTotal != null) {
      resolvedTotal = parseAmount(rawTotal);
    }
  }
  if (resolvedTotal == null) {
    missing.push("total_amount");
    score -= CRITICAL_PENALTIES.total_amount![0];
  } else if (!isValidAmount(resolvedTotal)) {
    invalid.push("total_amount");
    score -= CRITICAL_PENALTIES.total_amount![1];
  }

  // --- vendor_name ---
  const resolvedVendor =
    vendorName || (vendorInfo.name as string | undefined);
  if (!resolvedVendor || !resolvedVendor.trim()) {
    missing.push("vendor_name");
    score -= CRITICAL_PENALTIES.vendor_name![0];
  }

  // --- invoice_number ---
  const resolvedNumber =
    invoiceNumber || (invoiceInfo.number as string | undefined);
  if (!resolvedNumber || !resolvedNumber.trim()) {
    missing.push("invoice_number");
    score -= CRITICAL_PENALTIES.invoice_number![0];
  }

  // --- invoice_date ---
  const resolvedDate =
    invoiceDate || (invoiceInfo.date as string | undefined);
  if (!resolvedDate || !String(resolvedDate).trim()) {
    missing.push("invoice_date");
    score -= CRITICAL_PENALTIES.invoice_date![0];
  } else if (!isValidDate(String(resolvedDate))) {
    invalid.push("invoice_date");
    score -= CRITICAL_PENALTIES.invoice_date![1];
  }

  // --- currency ---
  const resolvedCurrency =
    detectedCurrency || (invoiceInfo.currency as string | undefined);
  if (resolvedCurrency && !isValidCurrency(resolvedCurrency)) {
    invalid.push("currency");
    issues.push(`Invalid currency code: ${resolvedCurrency}`);
    score -= 5;
  }

  // --- line items ---
  if (lineItems.length === 0) {
    issues.push("No line items extracted");
    score -= 10;
  }

  // --- cross-check: line items vs total ---
  if (resolvedTotal != null && lineItems.length > 0) {
    function itemPrice(item: Record<string, unknown>): number {
      if (item.extended_price != null) return Number(item.extended_price);
      if (item.total_price != null) return Number(item.total_price);
      return 0;
    }

    const pricedItems = lineItems.filter(
      (i) => i.extended_price != null || i.total_price != null,
    );
    const itemsSum = pricedItems.reduce(
      (sum, i) => sum + itemPrice(i),
      0,
    );

    if (itemsSum > 0) {
      const lineTax = lineItems
        .filter((i) => i.tax_amount != null)
        .reduce((sum, i) => sum + Number(i.tax_amount), 0);
      const hasLineTax = lineItems.some((i) => i.tax_amount != null);
      const headerTax = parseAmountOrZero(invoiceInfo.tax);
      const tax = hasLineTax ? lineTax : headerTax;
      const freight = parseAmountOrZero(invoiceInfo.freight);
      const shipping = parseAmountOrZero(invoiceInfo.shipping);
      const discount = parseAmountOrZero(invoiceInfo.discount);

      const computed =
        Math.round((itemsSum + tax + freight + shipping - discount) * 100) /
        100;
      const discrepancy = Math.abs(resolvedTotal - computed);
      const pct = discrepancy / Math.max(resolvedTotal, 0.01);

      if (discrepancy > 5.0 || pct > 0.05) {
        issues.push(
          `Line items sum (${itemsSum.toFixed(2)}) + tax/freight/shipping = ${computed.toFixed(2)} differs from total (${resolvedTotal.toFixed(2)}) by ${discrepancy.toFixed(2)}`,
        );
        score -= 10;
      } else if (discrepancy > 1.0) {
        issues.push(`Minor total discrepancy: ${discrepancy.toFixed(2)}`);
        score -= 5;
      }
    }
  }

  return {
    score: Math.max(0, score),
    issues,
    missingCriticalFields: missing,
    invalidFields: invalid,
  };
}

export function isQualityPoor(
  quality: QualityScore,
  threshold: number = 70,
): boolean {
  return (
    quality.score < threshold ||
    quality.missingCriticalFields.length > 0
  );
}

export function getFieldsNeedingReextraction(
  quality: QualityScore,
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const f of [
    ...quality.missingCriticalFields,
    ...quality.invalidFields,
  ]) {
    if (!seen.has(f)) {
      seen.add(f);
      result.push(f);
    }
  }
  return result;
}
