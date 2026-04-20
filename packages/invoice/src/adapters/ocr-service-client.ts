/**
 * HTTP client implementing OcrServicePort.
 *
 * Calls the real OCR service's POST /parse-and-extract endpoint.
 *
 * Phase 0a contract: each invoice segment returns raw_extraction + canonical_extraction
 * (header+summary) + line_items[] where each element has its own raw/canonical split.
 * Legacy top-level `extraction` + per-segment `extraction` are preserved as aliases
 * until Phase 5b removes them.
 */

import type {
  CanonicalExtraction,
  CanonicalExtractionDetails,
  ClassificationResult,
  LineItemCanonical,
  LineItemInput,
  LineItemResult,
  OcrInvoiceExtraction,
  OcrQualityScore,
  OcrServicePort,
  ParseAndExtractRequest,
  ParseAndExtractResponse,
  PerInvoiceResult,
  RawExtraction,
} from "../ports/ocr-service.js";

// ---------------------------------------------------------------------------
// Raw shapes returned by the Python OCR service (snake_case throughout)
// ---------------------------------------------------------------------------

interface RawFlatExtraction {
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  vendor_name: string | null;
  vendor_address: string | null;
  vendor_phone: string | null;
  vendor_email: string | null;
  customer_name: string | null;
  customer_address: string | null;
  subtotal: number | null;
  tax_amount: number | null;
  tax_rate: number | null;
  total_amount: number | null;
  currency: string | null;
  payment_terms: string | null;
  purchase_order_number: string | null;
  line_items: Array<{
    description: string;
    quantity: number | null;
    unit_price: number | null;
    total: number | null;
    unit_of_measure: string | null;
    category: string | null;
    item_code: string | null;
  }>;
}

interface RawQuality {
  score: number;
  issues: string[];
  missing_critical: string[];
  invalid_fields: string[];
  passes_used: number;
}

interface RawLineItemResult {
  raw_extraction: Record<string, unknown>;
  canonical_extraction: LineItemCanonical; // snake_case aligns with TS type
}

interface RawPerInvoice {
  // Phase 0a shape.
  raw_extraction?: RawExtraction;
  canonical_extraction?: CanonicalExtraction;
  line_items?: RawLineItemResult[];

  // Legacy alias (populated by the OCR service for one release).
  extraction: RawFlatExtraction;

  quality: RawQuality;
  pages: { start: number; end: number };
}

interface RawResponse {
  invoices?: RawPerInvoice[];

  // Legacy top-level aliases.
  extraction: RawFlatExtraction;
  quality: RawQuality;

  parsing: {
    strategy_used: string;
    page_count: number;
    tables_found: number;
    segment_count?: number;
  };
  processing_time_ms: number;
}

// ---------------------------------------------------------------------------
// Mappers
// ---------------------------------------------------------------------------

function mapLegacyExtraction(r: RawFlatExtraction): OcrInvoiceExtraction {
  return {
    invoiceNumber: r.invoice_number,
    invoiceDate: r.invoice_date,
    dueDate: r.due_date,
    vendorName: r.vendor_name,
    vendorAddress: r.vendor_address,
    vendorPhone: r.vendor_phone,
    vendorEmail: r.vendor_email,
    customerName: r.customer_name,
    customerAddress: r.customer_address,
    subtotal: r.subtotal,
    taxAmount: r.tax_amount,
    taxRate: r.tax_rate,
    totalAmount: r.total_amount,
    currency: r.currency,
    paymentTerms: r.payment_terms,
    purchaseOrderNumber: r.purchase_order_number,
    lineItems: (r.line_items ?? []).map((li) => ({
      description: li.description,
      quantity: li.quantity,
      unitPrice: li.unit_price,
      total: li.total,
      unitOfMeasure: li.unit_of_measure,
      category: li.category,
      itemCode: li.item_code,
    })),
  };
}

function mapQuality(r: RawQuality): OcrQualityScore {
  return {
    score: r.score,
    issues: r.issues,
    missingCritical: r.missing_critical,
    invalidFields: r.invalid_fields,
    passesUsed: r.passes_used,
  };
}

/**
 * When the OCR response doesn't yet carry the Phase 0a canonical_extraction
 * (old service build talking to new worker), synthesise it from the legacy
 * flat extraction. Returns a best-effort CanonicalExtraction so the worker
 * path still compiles and works.
 */
function synthesiseCanonicalFromLegacy(
  flat: RawFlatExtraction,
): CanonicalExtraction {
  const details: CanonicalExtractionDetails = {
    invoice_number: flat.invoice_number,
    invoice_date: flat.invoice_date,
    due_date: flat.due_date,
    vendor_name: flat.vendor_name,
    vendor_address: flat.vendor_address,
    vendor_phone: flat.vendor_phone,
    vendor_email: flat.vendor_email,
    customer_name: flat.customer_name,
    customer_address: flat.customer_address,
    currency: flat.currency,
    payment_terms: flat.payment_terms,
    purchase_order_number: flat.purchase_order_number,
    subtotal_amount: flat.subtotal,
    tax_amount: flat.tax_amount,
    tax_rate: flat.tax_rate,
    total_amount: flat.total_amount,
    extra_fields: {},
  };
  return {
    details,
    document_type: "invoice",
    is_invoice_confidence: 1.0,
  };
}

function synthesiseLineItemsFromLegacy(
  flat: RawFlatExtraction,
): LineItemResult[] {
  return (flat.line_items ?? []).map((li) => ({
    raw_extraction: {}, // old service didn't capture per-line literal labels
    canonical_extraction: {
      description: li.description,
      quantity: li.quantity,
      unit_price: li.unit_price,
      extended_price: li.total, // legacy `total` → canonical `extended_price`
      unit: li.unit_of_measure, // legacy `unit_of_measure` → canonical `unit`
      item_code: li.item_code,
      extra_fields: {},
    } satisfies LineItemCanonical,
  }));
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

export class OcrServiceClient implements OcrServicePort {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(opts: { baseUrl: string; timeoutMs?: number }) {
    this.baseUrl = opts.baseUrl.replace(/\/$/, "");
    this.timeoutMs = opts.timeoutMs ?? 120_000;
  }

  async parseAndExtract(
    request: ParseAndExtractRequest,
  ): Promise<ParseAndExtractResponse> {
    const body: Record<string, unknown> = {
      file_path: request.filePath,
      strategy: request.strategy ?? "fast",
    };

    if (request.orgContext) {
      body.org_context = {
        company_name: request.orgContext.companyName ?? null,
        known_vendors: request.orgContext.knownVendors ?? [],
      };
    }
    if (request.maxPasses != null) body.max_passes = request.maxPasses;
    if (request.userId != null) body.user_id = request.userId;

    const res = await fetch(`${this.baseUrl}/parse-and-extract`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(
        `OCR service parse-and-extract failed: ${res.status} ${res.statusText} — ${text}`,
      );
    }

    const data = (await res.json()) as RawResponse;

    // Always populate invoices[]. If the service is still on an older response
    // shape (no invoices[] field), synthesise a 1-element array from the legacy
    // top-level extraction/quality fields.
    const pageCount = data.parsing.page_count;
    const rawInvoices: RawPerInvoice[] =
      data.invoices && data.invoices.length > 0
        ? data.invoices
        : [
            {
              extraction: data.extraction,
              quality: data.quality,
              pages: { start: 1, end: Math.max(pageCount, 1) },
            },
          ];

    const invoices: PerInvoiceResult[] = rawInvoices.map((inv) => {
      // Use Phase 0a shape when present; synthesise from legacy otherwise.
      const canonical = inv.canonical_extraction
        ?? synthesiseCanonicalFromLegacy(inv.extraction);
      const rawExt = inv.raw_extraction ?? { details: {} };
      const lineItems = inv.line_items ?? synthesiseLineItemsFromLegacy(inv.extraction);

      return {
        raw_extraction: rawExt,
        canonical_extraction: canonical,
        line_items: lineItems,
        quality: mapQuality(inv.quality),
        pages: { start: inv.pages.start, end: inv.pages.end },
        extraction: mapLegacyExtraction(inv.extraction),
      };
    });

    return {
      invoices,
      extraction: invoices[0]!.extraction,
      quality: invoices[0]!.quality,
      parsing: {
        strategyUsed: data.parsing.strategy_used,
        pageCount: data.parsing.page_count,
        tablesFound: data.parsing.tables_found,
        segmentCount: data.parsing.segment_count ?? invoices.length,
      },
      processingTimeMs: data.processing_time_ms,
    };
  }

  async classifyLineItems(
    items: LineItemInput[],
  ): Promise<ClassificationResult[]> {
    // Classification is not part of the OCR service — handled by the
    // normalization pipeline's category assigner. This is a no-op stub
    // that returns empty categories so the ClassifyStep can be replaced
    // by the NormalizeStep's CategoryAssigner.
    return items.map((i) => ({
      itemCode: i.itemCode,
      category: "COS-OTHER",
    }));
  }
}
