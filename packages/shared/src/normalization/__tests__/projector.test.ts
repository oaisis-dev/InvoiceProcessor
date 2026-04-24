/**
 * Phase 0b — Projector reads flat normalized_document.details.
 */

import { describe, expect, it } from "bun:test";

import { Projector } from "../projector.js";

describe("Projector — flat details shape (Phase 0b)", () => {
  it("promotes indexed subset from details", () => {
    const doc = {
      details: {
        vendor_name: "Acme",
        invoice_number: "INV-001",
        invoice_date: "2026-06-15",
        total_amount: 100.50,
        subtotal_amount: 90.00, // not an indexed column — should NOT be promoted
      },
    };
    expect(Projector.project(doc)).toEqual({
      vendor_name: "Acme",
      invoice_number: "INV-001",
      invoice_date: "2026-06-15",
      total_amount: 100.50,
    });
  });

  it("coerces numeric total_amount to 2 decimal places", () => {
    const doc = {
      details: {
        total_amount: 123.456789,
      },
    };
    expect(Projector.project(doc).total_amount).toBe(123.46);
  });

  it("returns empty object when details missing", () => {
    expect(Projector.project({})).toEqual({});
  });

  it("skips null values", () => {
    const doc = {
      details: {
        vendor_name: null,
        invoice_number: "INV-001",
      },
    };
    expect(Projector.project(doc)).toEqual({ invoice_number: "INV-001" });
  });

  it("does NOT promote user-added canonical fields", () => {
    const doc = {
      details: {
        vendor_name: "Acme",
        driver_name: "John D.", // custom — not in PROMOTED_KEYS
        purchase_order: "PO-123",
      },
    };
    const out = Projector.project(doc);
    expect(out.vendor_name).toBe("Acme");
    expect(out).not.toHaveProperty("driver_name");
    expect(out).not.toHaveProperty("purchase_order");
  });
});
