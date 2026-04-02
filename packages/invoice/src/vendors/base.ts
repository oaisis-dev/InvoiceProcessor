/**
 * VendorParser interface -- contract for vendor-specific line item parsing.
 *
 * Translated from backend/worker-invoice-processor/src/vendors/base.py
 */

export interface VendorParser {
  parse(rawText: string): Record<string, unknown>[];
}
