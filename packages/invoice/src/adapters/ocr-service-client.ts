/**
 * HTTP client implementing OcrServicePort.
 *
 * Calls the real OCR service's POST /parse-and-extract endpoint.
 */

import type {
  ClassificationResult,
  LineItemInput,
  OcrInvoiceExtraction,
  OcrQualityScore,
  OcrServicePort,
  ParseAndExtractRequest,
  ParseAndExtractResponse,
  PerInvoiceResult,
} from "../ports/ocr-service.js";

// Raw snake_case shapes returned by the Python OCR service.
interface RawExtraction {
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

interface RawPerInvoice {
  extraction: RawExtraction;
  quality: RawQuality;
  pages: { start: number; end: number };
}

interface RawResponse {
  invoices?: RawPerInvoice[]; // new shape (multi-invoice)
  extraction: RawExtraction; // legacy: mirrors invoices[0]
  quality: RawQuality; // legacy: mirrors invoices[0]
  parsing: {
    strategy_used: string;
    page_count: number;
    tables_found: number;
    segment_count?: number;
  };
  processing_time_ms: number;
}

function mapExtraction(r: RawExtraction): OcrInvoiceExtraction {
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

    // Always populate invoices[]. If the OCR service is still on the old
    // response shape (no invoices[] field), synthesize a 1-element array
    // from the legacy extraction/quality fields.
    const pageCount = data.parsing.page_count;
    const invoices: PerInvoiceResult[] =
      data.invoices && data.invoices.length > 0
        ? data.invoices.map((inv) => ({
            extraction: mapExtraction(inv.extraction),
            quality: mapQuality(inv.quality),
            pages: { start: inv.pages.start, end: inv.pages.end },
          }))
        : [
            {
              extraction: mapExtraction(data.extraction),
              quality: mapQuality(data.quality),
              pages: { start: 1, end: Math.max(pageCount, 1) },
            },
          ];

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
