/**
 * Phase 0b — VerifyDocumentStep reads metadata.ocr.document_type + .is_invoice_confidence.
 *
 * No more legacy `metadata.document_type` top-level key; no more
 * `metadata["Invoice Information"]` fallback heuristic.
 */

import { beforeEach, describe, expect, it, mock } from "bun:test";

import { VerifyDocumentStep } from "../verify-document.js";

function makeInvoice(metadata: Record<string, unknown>) {
  return {
    id: "inv-1",
    org_id: "org-1",
    metadata,
    normalization_status: "pending",
  } as any;
}

function makeStubRepo() {
  return {
    updateNonInvoiceFlag: mock(async () => {}),
    updateMetadata: mock(async () => {}),
  } as any;
}

describe("VerifyDocumentStep — Phase 0b", () => {
  let repo: ReturnType<typeof makeStubRepo>;
  let step: VerifyDocumentStep;

  beforeEach(() => {
    repo = makeStubRepo();
    step = new VerifyDocumentStep(repo);
  });

  it("flags a non-invoice document when ocr.document_type is 'receipt'", async () => {
    const invoice = makeInvoice({
      ocr: { document_type: "receipt", is_invoice_confidence: 0.6 },
    });

    await step.execute(invoice);

    expect(repo.updateNonInvoiceFlag).toHaveBeenCalledWith("inv-1", true);
    expect(invoice.is_non_invoice).toBe(true);
    // Recommendation carries the classifier signal so the UI can render it.
    const lastCall = repo.updateMetadata.mock.calls.at(-1) as any[];
    const updates = lastCall[1] as Record<string, unknown>;
    expect(updates.is_non_invoice).toBe(true);
    const rec = updates.non_invoice_recommendation as Record<string, unknown>;
    expect(rec.document_type).toBe("receipt");
    expect(rec.is_invoice_confidence).toBe(0.6);
  });

  it("flags low-confidence 'invoice' as non-invoice (confidence < 0.3)", async () => {
    const invoice = makeInvoice({
      ocr: { document_type: "invoice", is_invoice_confidence: 0.1 },
    });

    await step.execute(invoice);

    expect(repo.updateNonInvoiceFlag).toHaveBeenCalledWith("inv-1", true);
  });

  it("does NOT flag a high-confidence invoice", async () => {
    const invoice = makeInvoice({
      ocr: { document_type: "invoice", is_invoice_confidence: 0.97 },
    });

    await step.execute(invoice);

    expect(repo.updateNonInvoiceFlag).toHaveBeenCalledWith("inv-1", false);
    expect(invoice.is_non_invoice).toBe(false);
  });

  it("defaults to 'invoice' @ 1.0 when metadata.ocr is missing (safe default)", async () => {
    const invoice = makeInvoice({}); // no ocr subtree at all
    await step.execute(invoice);
    // Missing signal defaults mean "treat as invoice" — no false positives.
    expect(repo.updateNonInvoiceFlag).toHaveBeenCalledWith("inv-1", false);
  });

  it("shouldRun returns false once already verified", async () => {
    const invoice = makeInvoice({ document_verified: true });
    expect(await step.shouldRun(invoice)).toBe(false);
  });
});
