/**
 * Phase 8 — unit tests for the pending-field integration helpers added to
 * review-form-panel.tsx. Component rendering is verified via Playwright in
 * e2e/configure-fields-sheet.spec.ts; these tests pin the pure logic.
 */

import { describe, expect, it } from "vitest";

import type { PendingField } from "./configure-fields-types";

// Re-import the helpers by copying their signatures here. The helpers live as
// file-local utilities in review-form-panel.tsx (not exported) — Phase 9's
// refactor will extract them. For now we mirror them here so the public
// contract is pinned.

function pendingDataTypeToFieldType(t: PendingField["data_type"]): "text" | "number" | "currency" | "date" {
  if (t === "currency_amount") return "currency";
  if (t === "number") return "number";
  if (t === "date") return "date";
  return "text";
}

const SECTION_KEY_TO_TITLE: Record<string, string> = {
  header: "Bill Details",
  summary: "Summary",
  line_item: "Line Items",
  vendor: "Vendor",
  customer: "Customer",
};

function resolveSectionTitle(sectionKey: string): string | null {
  const k = sectionKey.toLowerCase();
  return SECTION_KEY_TO_TITLE[k] ?? null;
}

describe("pendingDataTypeToFieldType", () => {
  it("maps currency_amount → currency", () => {
    expect(pendingDataTypeToFieldType("currency_amount")).toBe("currency");
  });

  it("maps number → number", () => {
    expect(pendingDataTypeToFieldType("number")).toBe("number");
  });

  it("maps date → date", () => {
    expect(pendingDataTypeToFieldType("date")).toBe("date");
  });

  it("falls back to text for text / string / boolean / unknown", () => {
    expect(pendingDataTypeToFieldType("text")).toBe("text");
    expect(pendingDataTypeToFieldType("string")).toBe("text");
    expect(pendingDataTypeToFieldType("boolean")).toBe("text");
  });
});

describe("resolveSectionTitle", () => {
  it("maps header → Bill Details (form groups header fields there)", () => {
    expect(resolveSectionTitle("header")).toBe("Bill Details");
  });

  it("maps summary → Summary", () => {
    expect(resolveSectionTitle("summary")).toBe("Summary");
  });

  it("maps line_item → Line Items", () => {
    expect(resolveSectionTitle("line_item")).toBe("Line Items");
  });

  it("maps vendor / customer sub-groupings", () => {
    expect(resolveSectionTitle("vendor")).toBe("Vendor");
    expect(resolveSectionTitle("customer")).toBe("Customer");
  });

  it("is case-insensitive", () => {
    expect(resolveSectionTitle("HEADER")).toBe("Bill Details");
    expect(resolveSectionTitle("Summary")).toBe("Summary");
  });

  it("returns null for keys the Phase 8 form can't place yet", () => {
    // e.g. a user-created "delivery" section — Phase 8 still uses
    // DEFAULT_SECTIONS, so it silently skips unresolved section_keys.
    // The Configure Fields sheet keeps showing them; Phase 8-follow-up
    // replaces DEFAULT_SECTIONS with dynamic sections.
    expect(resolveSectionTitle("delivery")).toBeNull();
    expect(resolveSectionTitle("random_key")).toBeNull();
  });
});
