/**
 * HTTP client implementing OcrServicePort using fetch.
 */

import type {
  ClassificationResult,
  ExtractionResult,
  LineItemInput,
  OcrServicePort,
  RotatePdfResponse,
} from "../ports/ocr-service.js";

export class OcrServiceClient implements OcrServicePort {
  constructor(private readonly baseUrl: string) {}

  async rotatePdf(pdfUrl: string): Promise<RotatePdfResponse> {
    const res = await fetch(`${this.baseUrl}/rotate-pdf`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pdf_url: pdfUrl }),
    });
    if (!res.ok) {
      throw new Error(
        `OCR service rotate-pdf failed: ${res.status} ${res.statusText}`,
      );
    }
    const data = (await res.json()) as {
      corrected_url: string;
      was_rotated: boolean;
    };
    return {
      correctedUrl: data.corrected_url,
      wasRotated: data.was_rotated,
    };
  }

  async extractInvoice(
    pdfUrl: string,
    pageCount: number,
  ): Promise<ExtractionResult> {
    const res = await fetch(`${this.baseUrl}/extract`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pdf_url: pdfUrl, page_count: pageCount }),
    });
    if (!res.ok) {
      throw new Error(
        `OCR service extract failed: ${res.status} ${res.statusText}`,
      );
    }
    const data = (await res.json()) as {
      invoice_info: Record<string, unknown>;
      vendor_info: Record<string, unknown>;
      customer_info: Record<string, unknown>;
      line_items: Record<string, unknown>[];
      raw_response: string;
      document_type: string;
      is_invoice_confidence: number;
    };
    return {
      invoiceInfo: data.invoice_info,
      vendorInfo: data.vendor_info,
      customerInfo: data.customer_info,
      lineItems: data.line_items,
      rawResponse: data.raw_response,
      documentType: data.document_type,
      isInvoiceConfidence: data.is_invoice_confidence,
    };
  }

  async classifyLineItems(
    items: LineItemInput[],
  ): Promise<ClassificationResult[]> {
    const res = await fetch(`${this.baseUrl}/classify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: items.map((i) => ({
          item_code: i.itemCode,
          description: i.description,
        })),
      }),
    });
    if (!res.ok) {
      throw new Error(
        `OCR service classify failed: ${res.status} ${res.statusText}`,
      );
    }
    const data = (await res.json()) as {
      results: { item_code: string; category: string }[];
    };
    return data.results.map((r) => ({
      itemCode: r.item_code,
      category: r.category,
    }));
  }
}
