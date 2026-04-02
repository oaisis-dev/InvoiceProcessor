/**
 * Sysco invoice line item parser.
 *
 * Translated from backend/worker-invoice-processor/src/vendors/sysco.py
 * Regex-based parser for Sysco invoice line items from OCR text.
 */

import type { VendorParser } from "./base.js";

const PATTERN =
  /^\s*(\w)\s+(\d+)\s*([a-zA-Z]*?)\s*([a-zA-Z]*)\s+([\d.-]*)\s*([Ll][Bb]|[Gg][Aa][lL]|[oO][zZ]|[cC][tT]|#[Aa][vV][gG]|#|[oO][nN][lL][yY]|[fF][tT])(.*)[ ]+(\d+)\s+([\d.]+)\s+([\d.]+)/;

const T_WT_PATTERN = /[tT]\/[wW][tT]=+\s*(\d+[\.\d]*)/;

function validateQuantity(qty: string): number | string {
  const match = qty.trim().match(/^(\d+)/);
  return match ? Number.parseInt(match[1]!, 10) : "N/A";
}

function validatePackSize(value: string): [string, string] {
  value = value.trim();
  try {
    // Alpha + numeric (e.g., ONLY18)
    const alphaMatch = value.match(/^([A-Za-z-]+)(\d+)$/);
    if (alphaMatch) return [alphaMatch[1]!, alphaMatch[2]!];

    // Dash like 1012-14
    const dashMatch = value.match(/^(\d{2})(\d+-\d+)$/);
    if (dashMatch) return [dashMatch[1]!, dashMatch[2]!];

    // Standard numeric or decimal (e.g., 619.6, 65)
    if (/^\d+(\.\d+)?$/.test(value)) {
      return [value[0]!, value.slice(1)];
    }
  } catch {
    // fall through
  }
  return ["N/A", "N/A"];
}

export class SyscoParser implements VendorParser {
  parse(rawText: string): Record<string, unknown>[] {
    const items: Record<string, unknown>[] = [];
    const lines = rawText.split("\n");

    for (const line of lines) {
      const match = PATTERN.exec(line);
      if (match) {
        const quantity = validateQuantity(match[2]!);
        const [pack, size] = validatePackSize(match[5]!.trim());

        items.push({
          qty: quantity,
          pack,
          size,
          unit: match[6]!.trim(),
          description: match[7]!.trim(),
          item_code: match[8]!.trim(),
          unit_price: match[9]!.trim(),
          extended_price: match[10]!.trim(),
        });
      }

      // T/WT override
      const tMatch = T_WT_PATTERN.exec(line);
      if (tMatch && items.length > 0) {
        items[items.length - 1]!.size = tMatch[1]!.trim();
      }
    }

    return items;
  }
}
