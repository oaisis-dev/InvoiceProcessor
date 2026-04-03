/**
 * HTTP client implementing OcrServicePort.
 *
 * Calls the real OCR service's POST /parse-and-extract endpoint.
 */

import type {
  ClassificationResult,
  LineItemInput,
  OcrServicePort,
  ParseAndExtractRequest,
  ParseAndExtractResponse,
} from "../ports/ocr-service.js";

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

    const data = (await res.json()) as {
      extraction: {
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
      };
      quality: {
        score: number;
        issues: string[];
        missing_critical: string[];
        invalid_fields: string[];
        passes_used: number;
      };
      parsing: {
        strategy_used: string;
        page_count: number;
        tables_found: number;
      };
      processing_time_ms: number;
    };

    return {
      extraction: {
        invoiceNumber: data.extraction.invoice_number,
        invoiceDate: data.extraction.invoice_date,
        dueDate: data.extraction.due_date,
        vendorName: data.extraction.vendor_name,
        vendorAddress: data.extraction.vendor_address,
        vendorPhone: data.extraction.vendor_phone,
        vendorEmail: data.extraction.vendor_email,
        customerName: data.extraction.customer_name,
        customerAddress: data.extraction.customer_address,
        subtotal: data.extraction.subtotal,
        taxAmount: data.extraction.tax_amount,
        taxRate: data.extraction.tax_rate,
        totalAmount: data.extraction.total_amount,
        currency: data.extraction.currency,
        paymentTerms: data.extraction.payment_terms,
        purchaseOrderNumber: data.extraction.purchase_order_number,
        lineItems: (data.extraction.line_items ?? []).map((li) => ({
          description: li.description,
          quantity: li.quantity,
          unitPrice: li.unit_price,
          total: li.total,
          unitOfMeasure: li.unit_of_measure,
          category: li.category,
          itemCode: li.item_code,
        })),
      },
      quality: {
        score: data.quality.score,
        issues: data.quality.issues,
        missingCritical: data.quality.missing_critical,
        invalidFields: data.quality.invalid_fields,
        passesUsed: data.quality.passes_used,
      },
      parsing: {
        strategyUsed: data.parsing.strategy_used,
        pageCount: data.parsing.page_count,
        tablesFound: data.parsing.tables_found,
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
