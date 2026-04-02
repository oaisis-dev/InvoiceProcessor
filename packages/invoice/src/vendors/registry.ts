/**
 * VendorRegistry -- dispatches vendor name to the appropriate parser.
 *
 * Translated from backend/worker-invoice-processor/src/vendors/registry.py
 */

import type { VendorParser } from "./base.js";
import { SyscoParser } from "./sysco.js";

export class VendorRegistry {
  private readonly parsers: Map<string, VendorParser>;

  constructor() {
    this.parsers = new Map([["sysco", new SyscoParser()]]);
  }

  getParser(vendorName: string): VendorParser | null {
    const vendorLower = vendorName.toLowerCase().trim();
    for (const [key, parser] of this.parsers) {
      if (vendorLower.includes(key)) return parser;
    }
    return null;
  }
}
