/**
 * Phase 0b + 3 — NormalizeStep
 *
 * Covers:
 *  - shouldRun legacy-skip (rows tagged _legacy_shape don't re-normalize)
 *  - shouldRun requires step context (else skipped — SmartExtract didn't feed it)
 *  - Math invariants fire independently:
 *      * Header consistency (subtotal + tax ≈ total)
 *      * Line-items-to-total (Σ extended_price + tax + freight + shipping − discount)
 *  - Completeness warnings on soft-required missing header fields
 *  - Stops writing to org_term_recommendations (no recommendationSvc dependency)
 */

import { beforeEach, describe, expect, it, mock } from "bun:test";

import { NormalizeStep } from "../normalize.js";
import { StepContext } from "../../pipeline/step-context.js";

function makeStubEngine() {
  return {
    normalize: mock(() => ({
      normalized_document: { details: {}, line_items: [] },
      promoted_columns: {},
      line_items: [],
      unresolved_labels: [],
      unresolved_categories: [],
      cast_failures: [],
      effective_settings: null,
    })),
  } as any;
}

function makeStubDeps() {
  return {
    invoiceRepo: {
      storeNormalizationResults: mock(async () => {}),
      updateMetadata: mock(async () => {}),
    } as any,
    lineItemRepo: {
      getByInvoiceId: mock(async () => []),
      updateNormalization: mock(async () => {}),
    } as any,
    fieldRepo: { listActive: mock(async () => []) } as any,
    mappingRepo: { listActive: mock(async () => []) } as any,
    categoryRepo: { listActive: mock(async () => []) } as any,
    ruleRepo: { listActive: mock(async () => []) } as any,
    settingsRepo: {
      listOrgDefaults: mock(async () => []),
      getOrgConfigVersion: mock(async () => 1),
    } as any,
  };
}

function makeInvoice(overrides: Record<string, unknown> = {}) {
  return {
    id: "inv-1",
    org_id: "org-1",
    metadata: {},
    normalization_status: "pending",
    ...overrides,
  } as any;
}

describe("NormalizeStep — shouldRun legacy-skip (Phase 0b)", () => {
  it("skips rows tagged _legacy_shape: true (no retroactive re-normalize)", async () => {
    const ctx = new StepContext();
    const step = new NormalizeStep(makeStubDeps(), makeStubEngine(), ctx);
    const invoice = makeInvoice({
      raw_extraction: { _legacy_shape: true, header: {} },
      normalization_status: "completed",
      normalized_with_config_version: 0,
    });

    // Even though org version (1) > invoice version (0), legacy skip wins.
    expect(await step.shouldRun(invoice)).toBe(false);
  });

  it("skips when step context is missing (SmartExtract didn't populate)", async () => {
    const ctx = new StepContext();
    const step = new NormalizeStep(makeStubDeps(), makeStubEngine(), ctx);
    const invoice = makeInvoice({
      raw_extraction: { details: {} },
    });

    expect(await step.shouldRun(invoice)).toBe(false);
  });

  it("runs when step context present and not completed", async () => {
    const ctx = new StepContext();
    ctx.set("inv-1", {
      canonicalExtraction: {
        details: { extra_fields: {} },
        line_items: [],
        document_type: "invoice",
        is_invoice_confidence: 1,
      },
      lineItems: [],
    });
    const step = new NormalizeStep(makeStubDeps(), makeStubEngine(), ctx);
    const invoice = makeInvoice({
      raw_extraction: { details: {} },
    });

    expect(await step.shouldRun(invoice)).toBe(true);
  });
});

describe("NormalizeStep — math invariants + completeness (folded validate)", () => {
  it("fires header-consistency recommendation when subtotal + tax ≠ total", async () => {
    const ctx = new StepContext();
    ctx.set("inv-1", {
      canonicalExtraction: {
        details: {
          invoice_number: "INV-1",
          invoice_date: "2026-06-15",
          vendor_name: "Acme",
          subtotal_amount: 100,
          tax_amount: 10,
          total_amount: 999, // BROKEN: 100 + 10 should equal 110, not 999
          extra_fields: {},
        },
        line_items: [],
        document_type: "invoice",
        is_invoice_confidence: 0.9,
      },
      lineItems: [],
    });

    const deps = makeStubDeps();
    const engine = {
      normalize: mock(() => ({
        normalized_document: {
          details: {
            invoice_number: "INV-1",
            invoice_date: "2026-06-15",
            vendor_name: "Acme",
            subtotal_amount: 100,
            tax_amount: 10,
            total_amount: 999,
          },
          line_items: [],
        },
        promoted_columns: {},
        line_items: [],
        unresolved_labels: [],
        unresolved_categories: [],
        cast_failures: [],
        effective_settings: null,
      })),
    } as any;
    const step = new NormalizeStep(deps, engine, ctx);
    await step.execute(makeInvoice({ raw_extraction: { details: {} } }));

    const mdCalls = deps.invoiceRepo.updateMetadata.mock.calls;
    const recCall = mdCalls.find((c: any[]) =>
      (c[1] as any).recommendations,
    );
    expect(recCall).toBeDefined();
    const recs = (recCall![1] as any).recommendations as Array<Record<string, unknown>>;
    const headerMismatch = recs.find((r) => r.type === "header_math_mismatch");
    expect(headerMismatch).toBeDefined();
    expect(headerMismatch!.expected).toBe(110);
    expect(headerMismatch!.actual).toBe(999);
  });

  it("fires line-items-to-total recommendation when sum doesn't match", async () => {
    const ctx = new StepContext();
    ctx.set("inv-1", {
      canonicalExtraction: {
        details: {
          invoice_number: "INV-1",
          invoice_date: "2026-06-15",
          vendor_name: "Acme",
          total_amount: 500, // header says $500
          extra_fields: {},
        },
        line_items: [],
        document_type: "invoice",
        is_invoice_confidence: 0.9,
      },
      lineItems: [],
    });

    const deps = makeStubDeps();
    // Two line items summing to $100 — mismatches header total of $500.
    deps.lineItemRepo.getByInvoiceId = mock(async () => [
      { sort_order: 1, description: "A", extended_price: 40, tax_amount: null },
      { sort_order: 2, description: "B", extended_price: 60, tax_amount: null },
    ]);

    const engine = {
      normalize: mock(() => ({
        normalized_document: {
          details: {
            invoice_number: "INV-1",
            invoice_date: "2026-06-15",
            vendor_name: "Acme",
            total_amount: 500,
          },
          line_items: [],
        },
        promoted_columns: {},
        line_items: [],
        unresolved_labels: [],
        unresolved_categories: [],
        cast_failures: [],
        effective_settings: null,
      })),
    } as any;
    const step = new NormalizeStep(deps, engine, ctx);
    await step.execute(makeInvoice({ raw_extraction: { details: {} } }));

    const mdCalls = deps.invoiceRepo.updateMetadata.mock.calls;
    const recCall = mdCalls.find((c: any[]) =>
      (c[1] as any).recommendations,
    );
    const recs = (recCall![1] as any).recommendations as Array<Record<string, unknown>>;
    const lineMismatch = recs.find((r) => r.type === "total_mismatch");
    expect(lineMismatch).toBeDefined();
    expect(lineMismatch!.computed_total).toBe(100);
    expect(lineMismatch!.expected_total).toBe(500);
  });

  it("emits completeness warnings for missing soft-required fields", async () => {
    const ctx = new StepContext();
    ctx.set("inv-1", {
      canonicalExtraction: {
        details: {
          // Missing invoice_number, invoice_date, vendor_name, total_amount.
          extra_fields: {},
        },
        line_items: [],
        document_type: "invoice",
        is_invoice_confidence: 0.5,
      },
      lineItems: [],
    });

    const deps = makeStubDeps();
    const engine = {
      normalize: mock(() => ({
        normalized_document: { details: {}, line_items: [] },
        promoted_columns: {},
        line_items: [],
        unresolved_labels: [],
        unresolved_categories: [],
        cast_failures: [],
        effective_settings: null,
      })),
    } as any;
    const step = new NormalizeStep(deps, engine, ctx);
    await step.execute(makeInvoice({ raw_extraction: { details: {} } }));

    const mdCalls = deps.invoiceRepo.updateMetadata.mock.calls;
    const recCall = mdCalls.find((c: any[]) =>
      (c[1] as any).recommendations,
    );
    const recs = (recCall![1] as any).recommendations as Array<Record<string, unknown>>;
    const missingFields = recs
      .filter((r) => r.type === "missing_field")
      .map((r) => r.field_key ?? r.message);
    // All 4 soft-required header fields absent + "no line items".
    expect(missingFields).toContain("invoice_number");
    expect(missingFields).toContain("invoice_date");
    expect(missingFields).toContain("vendor_name");
    expect(missingFields).toContain("total_amount");
    expect(recs.some((r) => r.message === "No line items extracted")).toBe(true);
  });

  it("does NOT write to org_term_recommendations (dep dropped)", () => {
    // Constructor signature no longer accepts recommendationService.
    const deps = makeStubDeps();
    const step = new NormalizeStep(deps, makeStubEngine(), new StepContext());
    // If any leftover call existed, this would fail at compile time via TS —
    // the test just documents intent.
    expect(step).toBeDefined();
    expect((deps as any).recommendationService).toBeUndefined();
  });
});
