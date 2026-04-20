/**
 * Phase 5b — SmartExtractStep fetches canonical fields from the repo and
 * forwards them to OcrServicePort.parseAndExtract so OCR can use its
 * dynamic-schema path.
 *
 * When the repo is omitted (backward compat), canonicalFields is not sent.
 */

import { beforeEach, describe, expect, it, mock } from "bun:test";

import type { PerInvoiceResult } from "../../ports/ocr-service.js";
import { StepContext } from "../../pipeline/step-context.js";
import { SmartExtractStep } from "../smart-extract.js";

function makeInvoice(orgId = "org-1") {
  return {
    id: "inv-root",
    org_id: orgId,
    stored_path: "invoices/inv-root.pdf",
    original_filename: "invoice.pdf",
    source: "upload",
    location_id: null,
    file_hash: "h",
    uploaded_by: "u",
    metadata: {} as Record<string, unknown>,
    raw_extraction: {} as Record<string, unknown>,
  } as any;
}

function makePerInvoiceResult(): PerInvoiceResult {
  return {
    raw_extraction: { details: {} },
    canonical_extraction: {
      details: { extra_fields: {} },
      document_type: "invoice",
      is_invoice_confidence: 0.96,
    },
    line_items: [],
    quality: {
      score: 90,
      issues: [],
      missingCritical: [],
      invalidFields: [],
      passesUsed: 1,
    },
    pages: { start: 1, end: 1 },
  };
}

function makeStubOcr(response = makePerInvoiceResult()) {
  const parseAndExtract = mock(async () => ({
    invoices: [response],
    parsing: {
      strategyUsed: "fast",
      pageCount: 1,
      tablesFound: 0,
      segmentCount: 1,
    },
    processingTimeMs: 123,
  }));
  return {
    parseAndExtract,
    classifyLineItems: mock(async () => []),
  } as any;
}

function makeStubInvoiceRepo() {
  return {
    insert: mock(async () => {}),
    storeRawExtraction: mock(async () => {}),
    storeMetadataOcr: mock(async () => {}),
  } as any;
}

function makeStubLineItemRepo() {
  return {
    bulkUpsert: mock(async () => {}),
  } as any;
}

describe("SmartExtractStep — Phase 5b canonical fields forwarding", () => {
  let invoiceRepo: ReturnType<typeof makeStubInvoiceRepo>;
  let lineItemRepo: ReturnType<typeof makeStubLineItemRepo>;
  let stepContext: StepContext;

  beforeEach(() => {
    invoiceRepo = makeStubInvoiceRepo();
    lineItemRepo = makeStubLineItemRepo();
    stepContext = new StepContext();
  });

  it("fetches canonical fields from the repo and forwards them in the OCR request", async () => {
    const specs = [
      {
        field_key: "invoice_number",
        display_name: "Invoice Number",
        section_type: "header" as const,
        data_type: "string" as const,
        aliases: ["Invoice #", "Bill No."],
      },
      {
        field_key: "total_amount",
        display_name: "Total",
        section_type: "summary" as const,
        data_type: "currency_amount" as const,
        aliases: ["Total"],
      },
    ];
    const canonicalFieldsRepo = {
      listForOrg: mock(async (orgId: string) => {
        expect(orgId).toBe("org-1");
        return specs;
      }),
    } as any;
    const ocr = makeStubOcr();

    const step = new SmartExtractStep(
      ocr,
      invoiceRepo,
      lineItemRepo,
      stepContext,
      canonicalFieldsRepo,
    );
    await step.execute(makeInvoice("org-1"));

    expect(canonicalFieldsRepo.listForOrg).toHaveBeenCalledTimes(1);
    const call = ocr.parseAndExtract.mock.calls[0] as any[];
    const requestArg = call[0];
    expect(requestArg.canonicalFields).toEqual(specs);
    expect(requestArg.filePath).toBe("invoices/inv-root.pdf");
    expect(requestArg.strategy).toBe("fast");
  });

  it("omits canonicalFields when no repo is supplied (backward-compat)", async () => {
    const ocr = makeStubOcr();
    const step = new SmartExtractStep(
      ocr,
      invoiceRepo,
      lineItemRepo,
      stepContext,
      // no canonicalFieldsRepo
    );
    await step.execute(makeInvoice());

    const call = ocr.parseAndExtract.mock.calls[0] as any[];
    const requestArg = call[0];
    expect(requestArg.canonicalFields).toBeUndefined();
  });
});
