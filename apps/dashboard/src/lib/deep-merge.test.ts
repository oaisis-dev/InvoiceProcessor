import { describe, expect, it } from "vitest";

import { deepMerge } from "./deep-merge";

describe("deepMerge", () => {
  it("overwrites primitives on the incoming side", () => {
    const out = deepMerge(
      { a: 1, b: "old" },
      { b: "new" },
    );
    expect(out).toEqual({ a: 1, b: "new" });
  });

  it("recursively merges nested plain objects", () => {
    const existing = {
      metadata: {
        ocr: { strategy: "fast", quality_score: 94 },
        parsing: { page_count: 3 },
      },
    };
    const incoming = {
      metadata: {
        recommendations: [{ type: "missing_field" }],
      },
    };
    const out = deepMerge(existing, incoming);
    expect(out.metadata).toEqual({
      ocr: { strategy: "fast", quality_score: 94 },
      parsing: { page_count: 3 },
      recommendations: [{ type: "missing_field" }],
    });
  });

  it("merges normalized_document.details without clobbering siblings", () => {
    const existing = {
      normalized_document: {
        details: {
          invoice_number: "INV-1",
          vendor_name: "Acme",
          total_amount: 100,
          extra_fields: { "Old Label": "old" },
        },
      },
    };
    const incoming = {
      normalized_document: {
        details: {
          vendor_name: "Acme (corrected)",
        },
      },
    };
    const out = deepMerge(existing, incoming);
    expect(out.normalized_document).toEqual({
      details: {
        invoice_number: "INV-1",
        vendor_name: "Acme (corrected)",
        total_amount: 100,
        extra_fields: { "Old Label": "old" },
      },
    });
  });

  it("preserves existing extra_fields when incoming adds new labels", () => {
    const existing = {
      normalized_document: {
        details: {
          extra_fields: { "Driver Name": "John" },
        },
      },
    };
    const incoming = {
      normalized_document: {
        details: {
          extra_fields: { "P.O. #": "PO-1" },
        },
      },
    };
    const out = deepMerge(existing, incoming);
    expect(out.normalized_document).toEqual({
      details: {
        extra_fields: { "Driver Name": "John", "P.O. #": "PO-1" },
      },
    });
  });

  it("replaces arrays wholesale instead of merging element-by-element", () => {
    const existing = { tags: ["a", "b", "c"] };
    const incoming = { tags: ["x"] };
    const out = deepMerge(existing, incoming);
    expect(out.tags).toEqual(["x"]);
  });

  it("replaces a primitive with an object when types diverge", () => {
    const existing = { x: "string" };
    const incoming = { x: { nested: true } };
    const out = deepMerge(existing, incoming);
    expect(out).toEqual({ x: { nested: true } });
  });

  it("replaces an object with a primitive when types diverge", () => {
    const existing = { x: { nested: true } };
    const incoming = { x: null };
    const out = deepMerge(existing, incoming);
    expect(out).toEqual({ x: null });
  });

  it("skips undefined values on the incoming side", () => {
    const existing = { a: 1, b: 2 };
    const incoming = { a: undefined, b: 99 };
    const out = deepMerge(existing, incoming);
    expect(out).toEqual({ a: 1, b: 99 });
  });

  it("explicit null deletes the value by overwriting", () => {
    const existing = { a: { b: "kept" } };
    const incoming = { a: null };
    const out = deepMerge(existing, incoming);
    expect(out).toEqual({ a: null });
  });

  it("does not mutate the existing or incoming inputs", () => {
    const existing = { metadata: { ocr: { strategy: "fast" } } };
    const incoming = { metadata: { recommendations: ["x"] } };
    const out = deepMerge(existing, incoming);
    expect(existing.metadata).toEqual({ ocr: { strategy: "fast" } });
    expect(incoming.metadata).toEqual({ recommendations: ["x"] });
    expect(out.metadata).toEqual({
      ocr: { strategy: "fast" },
      recommendations: ["x"],
    });
  });

  it("merges three-deep nesting (canonical_extraction.details.extra_fields case)", () => {
    const existing = {
      a: { b: { c1: 1, c2: { d: "kept" } } },
    };
    const incoming = {
      a: { b: { c2: { e: "added" } } },
    };
    const out = deepMerge(existing, incoming);
    expect(out).toEqual({
      a: { b: { c1: 1, c2: { d: "kept", e: "added" } } },
    });
  });
});
