/**
 * SmartExtractStep — calls the OCR service and persists results.
 *
 * Phase 0b rewrite:
 *  - Thin persist over the Phase 0a OCR response (no reshape helpers).
 *  - Reassembles `invoices.raw_extraction` from per-segment + per-line raw labels.
 *  - Writes `metadata.ocr` + `metadata.parsing` telemetry only (no Invoice
 *    Information / Vendor Information / Customer Information blobs).
 *  - Emits step-context for NormalizeStep (canonical extraction + per-line canonicals).
 *
 * Multi-invoice PDFs still fan out: invoices[0] reuses the root row, [1..N]
 * get new sibling rows linked via parent_invoice_id. Siblings' downstream
 * normalize pass lands in Phase 3 (engine signature change).
 */

import type {
  CanonicalFieldsRepository,
  InvoiceRecord,
  InvoiceRepository,
  LineItemRepository,
} from "@invoiceprocessor/shared";

import type { StepContext } from "../pipeline/step-context.js";
import type { PipelineStep } from "../pipeline/step.js";
import type {
  LineItemResult,
  OcrCanonicalFieldSpec,
  OcrPageRange,
  OcrQualityScore,
  OcrServicePort,
  ParseAndExtractResponse,
  PerInvoiceResult,
  RawExtraction,
} from "../ports/ocr-service.js";

export class SmartExtractStep implements PipelineStep {
  readonly stageName = "smart_extraction";
  readonly progressWeight = 53;

  constructor(
    private readonly ocrService: OcrServicePort,
    private readonly invoiceRepo: InvoiceRepository,
    private readonly lineItemRepo: LineItemRepository,
    private readonly stepContext: StepContext,
    private readonly canonicalFieldsRepo?: CanonicalFieldsRepository,
  ) {}

  async shouldRun(invoice: InvoiceRecord): Promise<boolean> {
    // Re-run only if we haven't stored OCR telemetry yet for this invoice.
    // (The legacy "Invoice Information" probe is gone in Phase 0b.)
    const meta = invoice.metadata as Record<string, unknown>;
    return !meta.ocr;
  }

  async execute(invoice: InvoiceRecord): Promise<InvoiceRecord> {
    // Phase 5b — when a canonical-fields repo is wired in, fetch the merged
    // system+org spec list (with aliases) so OCR can use its dynamic-schema
    // path. Absent repo → old hardcoded-schema path.
    const canonicalFields: OcrCanonicalFieldSpec[] | undefined =
      this.canonicalFieldsRepo
        ? await this.canonicalFieldsRepo.listForOrg(invoice.org_id)
        : undefined;

    const response = await this.ocrService.parseAndExtract({
      filePath: invoice.stored_path,
      strategy: "fast",
      canonicalFields,
    });

    // Each segment corresponds to one invoice detected in the PDF.
    // Root reuses invoice.id; siblings get new UUIDs.
    for (let i = 0; i < response.invoices.length; i++) {
      const segment = response.invoices[i]!;
      const targetId = i === 0 ? invoice.id : crypto.randomUUID();

      if (i > 0) {
        await this.invoiceRepo.insert({
          invoiceId: targetId,
          orgId: invoice.org_id,
          originalFilename: invoice.original_filename,
          storedPath: invoice.stored_path,
          source: invoice.source,
          status: "queued",
          locationId: invoice.location_id,
          fileHash: invoice.file_hash,
          uploadedBy: invoice.uploaded_by,
          parentInvoiceId: invoice.id,
          metadata: {}, // populated via storeMetadataOcr below
        });
      }

      await this.persistSegment(targetId, segment, response);

      // Hand off to NormalizeStep via in-memory step context. Contains
      // header+summary canonical values + per-line canonicals (matching
      // invoice_line_items DB columns).
      this.stepContext.set(targetId, {
        canonicalExtraction: segment.canonical_extraction,
        lineItems: segment.line_items.map((li) => li.canonical_extraction),
      });
    }

    // Update root invoice's in-memory record with persisted state so
    // downstream steps that haven't been rewritten yet keep working.
    const root = response.invoices[0];
    if (root) {
      invoice.raw_extraction = reassembleRawExtraction(
        root.raw_extraction,
        root.line_items,
      );
      invoice.metadata = {
        ...(invoice.metadata as Record<string, unknown>),
        ocr: buildOcrMeta(root, response.processingTimeMs, response.parsing),
        parsing: buildParsingMeta(response.parsing, root.pages),
      };
    }

    return invoice;
  }

  /** Persist one invoice segment's raw extraction + metadata + line items. */
  private async persistSegment(
    targetId: string,
    segment: PerInvoiceResult,
    response: ParseAndExtractResponse,
  ): Promise<void> {
    // 1. Raw extraction — stitch header+summary literal labels with per-line.
    const rawForStorage = reassembleRawExtraction(
      segment.raw_extraction,
      segment.line_items,
    );
    await this.invoiceRepo.storeRawExtraction(targetId, rawForStorage);

    // 2. OCR + parsing telemetry into metadata (narrow setter, preserves other keys).
    await this.invoiceRepo.storeMetadataOcr(targetId, {
      ocr: buildOcrMeta(segment, response.processingTimeMs, response.parsing),
      parsing: buildParsingMeta(response.parsing, segment.pages),
    });

    // 3. Line items: bulk upsert canonical values (already keyed to DB columns).
    await this.persistLineItems(targetId, segment.line_items);
  }

  private async persistLineItems(
    invoiceId: string,
    lineItems: LineItemResult[],
  ): Promise<void> {
    if (lineItems.length === 0) return;

    const rows: Record<string, unknown>[] = [];
    for (const li of lineItems) {
      const canon = li.canonical_extraction;
      if (!canon.description?.toString().trim()) continue;
      // Coalesce extended_price ← amount when the former is null. The
      // system seed historically carried both `amount` and `extended_price`
      // as numeric line-item fields (semantically identical — the line
      // total), and Gemini reliably picked `amount`. Without this fallback,
      // invoices processed before migration 0059 deactivated `amount`
      // landed in invoice_line_items.extended_price = NULL despite the
      // LLM returning the correct value under a different key.
      //
      // `amount` isn't declared on LineItemCanonical, but reaches us via
      // the index signature / `extra='allow'` path on the dynamic model.
      const rawAmount = (canon as Record<string, unknown>).amount;
      const extendedPrice =
        canon.extended_price ??
        (typeof rawAmount === "number" ? rawAmount : null);
      rows.push({
        description: canon.description,
        quantity: canon.quantity,
        unit_price: canon.unit_price,
        extended_price: extendedPrice,
        unit: canon.unit,
        item_code: canon.item_code,
        tax_amount: canon.tax_amount,
        sort_order: rows.length + 1,
      });
    }

    if (rows.length > 0) {
      await this.lineItemRepo.bulkUpsert(invoiceId, rows);
    }
  }
}

// ---------------------------------------------------------------------------
// Helpers — storage shape assembly (no OCR reshape; just stitching + telemetry)
// ---------------------------------------------------------------------------

/**
 * Stitch the OCR response's split raw labels back into the flat
 * `{details, line_items}` shape the `invoices.raw_extraction` column holds.
 * OCR response keeps header+summary raw labels on segment.raw_extraction
 * and per-line raw labels on each line_items[i].raw_extraction.
 */
function reassembleRawExtraction(
  headerSummary: RawExtraction,
  lineItems: LineItemResult[],
): Record<string, unknown> {
  return {
    details: headerSummary.details,
    line_items: lineItems.map((li) => li.raw_extraction),
  };
}

function buildOcrMeta(
  segment: PerInvoiceResult,
  processingTimeMs: number,
  parsing: ParseAndExtractResponse["parsing"],
): Record<string, unknown> {
  const q: OcrQualityScore = segment.quality;
  return {
    strategy: parsing.strategyUsed,
    quality_score: q.score,
    quality_issues: q.issues,
    missing_critical: q.missingCritical,
    invalid_fields: q.invalidFields,
    passes_used: q.passesUsed,
    processing_time_ms: processingTimeMs,
    document_type: segment.canonical_extraction.document_type,
    is_invoice_confidence: segment.canonical_extraction.is_invoice_confidence,
  };
}

function buildParsingMeta(
  parsing: ParseAndExtractResponse["parsing"],
  pages: OcrPageRange,
): Record<string, unknown> {
  return {
    method: "smart_extract",
    page_count: parsing.pageCount,
    tables_found: parsing.tablesFound,
    source_pages: { start: pages.start, end: pages.end },
  };
}
