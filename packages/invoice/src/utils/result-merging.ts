/**
 * Confidence-weighted merging of two extraction results.
 *
 * Translated from backend/worker-invoice-processor/src/utils/result_merging.py
 */

import type { ExtractionResult } from "../domain/models.js";

function isEmpty(value: unknown): boolean {
  if (value == null) return true;
  if (typeof value === "string" && !value.trim()) return true;
  if (typeof value === "number" && value === 0) return true;
  return false;
}

function pickBest(
  primary: unknown,
  secondary: unknown,
  primaryConfidence: number,
  secondaryConfidence: number,
): unknown {
  const pEmpty = isEmpty(primary);
  const sEmpty = isEmpty(secondary);

  if (pEmpty && sEmpty) return primary;
  if (pEmpty) return secondary;
  if (sEmpty) return primary;

  if (secondaryConfidence > primaryConfidence + 0.1) return secondary;

  if (
    typeof primary === "string" &&
    typeof secondary === "string" &&
    secondary.length > primary.length * 1.5 &&
    secondaryConfidence >= primaryConfidence
  ) {
    return secondary;
  }

  return primary;
}

function pickBestDict(
  primary: Record<string, unknown>,
  secondary: Record<string, unknown>,
  primaryConfidence: number,
  secondaryConfidence: number,
): Record<string, unknown> {
  const allKeys = new Set([
    ...Object.keys(primary),
    ...Object.keys(secondary),
  ]);
  const merged: Record<string, unknown> = {};
  for (const key of allKeys) {
    merged[key] = pickBest(
      primary[key],
      secondary[key],
      primaryConfidence,
      secondaryConfidence,
    );
  }
  return merged;
}

export function mergeExtractionResults(
  primary: ExtractionResult,
  secondary: ExtractionResult,
  primaryConfidence: number = 0.7,
  secondaryConfidence: number = 0.5,
): ExtractionResult {
  const mergedInvoice = pickBestDict(
    primary.invoiceInfo ?? {},
    secondary.invoiceInfo ?? {},
    primaryConfidence,
    secondaryConfidence,
  );
  const mergedVendor = pickBestDict(
    primary.vendorInfo ?? {},
    secondary.vendorInfo ?? {},
    primaryConfidence,
    secondaryConfidence,
  );
  const mergedCustomer = pickBestDict(
    primary.customerInfo ?? {},
    secondary.customerInfo ?? {},
    primaryConfidence,
    secondaryConfidence,
  );

  const pItems = primary.lineItems ?? [];
  const sItems = secondary.lineItems ?? [];
  let mergedItems: Record<string, unknown>[];
  if (pItems.length === 0) {
    mergedItems = sItems;
  } else if (sItems.length === 0) {
    mergedItems = pItems;
  } else if (
    secondaryConfidence > primaryConfidence + 0.1 &&
    sItems.length >= pItems.length
  ) {
    mergedItems = sItems;
  } else {
    mergedItems = pItems;
  }

  const docType =
    primary.documentType || secondary.documentType || "invoice";
  const isInvoiceConf = Math.max(
    primary.isInvoiceConfidence,
    secondary.isInvoiceConfidence,
  );

  return {
    invoiceInfo: mergedInvoice,
    vendorInfo: mergedVendor,
    customerInfo: mergedCustomer,
    lineItems: mergedItems,
    rawResponse: primary.rawResponse || secondary.rawResponse,
    documentType: docType,
    isInvoiceConfidence: isInvoiceConf,
  };
}
