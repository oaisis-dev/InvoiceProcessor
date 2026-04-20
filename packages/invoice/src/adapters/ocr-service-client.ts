/**
 * HTTP client implementing OcrServicePort.
 *
 * Calls the real OCR service's POST /parse-and-extract endpoint.
 *
 * Phase 0a contract: each invoice segment returns raw_extraction +
 * canonical_extraction (header+summary) + line_items[] where each element
 * has its own raw/canonical split. Phase 5b removed the legacy top-level /
 * per-segment `extraction` aliases.
 */

import type {
  CanonicalExtraction,
  ClassificationResult,
  LineItemCanonical,
  LineItemInput,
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
  raw_extraction: RawExtraction;
  canonical_extraction: CanonicalExtraction;
  line_items: RawLineItemResult[];
  quality: RawQuality;
  pages: { start: number; end: number };
}

interface RawResponse {
  invoices: RawPerInvoice[];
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

function mapQuality(r: RawQuality): OcrQualityScore {
  return {
    score: r.score,
    issues: r.issues,
    missingCritical: r.missing_critical,
    invalidFields: r.invalid_fields,
    passesUsed: r.passes_used,
  };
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
    if (request.canonicalFields != null) {
      body.canonical_fields = request.canonicalFields;
    }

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

    const invoices: PerInvoiceResult[] = (data.invoices ?? []).map((inv) => ({
      raw_extraction: inv.raw_extraction ?? { details: {} },
      canonical_extraction: inv.canonical_extraction,
      line_items: inv.line_items ?? [],
      quality: mapQuality(inv.quality),
      pages: { start: inv.pages.start, end: inv.pages.end },
    }));

    return {
      invoices,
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
