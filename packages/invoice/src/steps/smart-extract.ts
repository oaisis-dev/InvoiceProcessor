/**
 * SmartExtractStep — calls the OCR service and persists results.
 *
 * OCR response is two flat blocks per invoice:
 *   raw       = { details, line_items }    (literal PDF labels)
 *   canonical = { details, line_items, document_type, is_invoice_confidence }
 *
 * Persistence:
 *  - `raw` maps 1:1 to `invoices.raw_extraction` JSONB.
 *  - `canonical.line_items` bulk-upserts into `invoice_line_items`.
 *  - Classifier + quality telemetry land in `metadata.ocr` via the narrow
 *    storeMetadataOcr setter (other metadata keys preserved).
 *  - StepContext carries `canonical` forward to NormalizeStep.
 *
 * Multi-invoice PDFs still fan out: invoices[0] reuses the root row, [1..N]
 * get new sibling rows linked via parent_invoice_id.
 */

import type {
  CanonicalFieldsRepository,
  InvoiceRecord,
  InvoiceRepository,
  LineItemRepository,
} from "@invoiceprocessor/shared";

import { ProviderError } from "../domain/exceptions.js";
import type { StepContext } from "../pipeline/step-context.js";
import type { PipelineStep } from "../pipeline/step.js";
import type {
  LineItemCanonical,
  OcrCanonicalFieldSpec,
  OcrQualityScore,
  OcrServicePort,
  ParseAndExtractResponse,
  PerInvoiceResult,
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

    // hi_res routes to LlamaParse (table-aware, ~3-10s) instead of
    // Unstructured fast mode (~200ms but misses multi-line table rows).
    // Complex invoices — especially multi-row item tables where each
    // description spans two lines — need the table-aware parser or the
    // line items come back empty.
    const response = await this.ocrService.parseAndExtract({
      filePath: invoice.stored_path,
      strategy: "hi_res",
      canonicalFields,
    });

    // Gate transient extraction failures (e.g. Gemini multimodal timeout)
    // before any persistence. ProviderError → orchestrator sets status back
    // to queued and re-throws → Pub/Sub redelivers with backoff. Persisting
    // first would set meta.ocr, making shouldRun() return false on retry.
    const failedSegment = response.invoices.find(
      (seg) =>
        seg.quality.score === 0 &&
        seg.quality.issues.some((i) => i === "dynamic_extraction_failed"),
    );
    if (failedSegment) {
      throw new ProviderError(
        `OCR extraction returned empty result (issues: ${failedSegment.quality.issues.join(", ")})`,
      );
    }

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
        canonicalExtraction: segment.canonical,
        lineItems: segment.canonical.line_items,
      });
    }

    // Update root invoice's in-memory record with persisted state so
    // downstream steps that haven't been rewritten yet keep working.
    const root = response.invoices[0];
    if (root) {
      invoice.raw_extraction = {
        details: root.raw.details,
        line_items: root.raw.line_items,
      };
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
    // 1. Raw extraction — OCR `raw` block maps 1:1 to the JSONB column.
    await this.invoiceRepo.storeRawExtraction(targetId, {
      details: segment.raw.details,
      line_items: segment.raw.line_items,
    });

    // 2. OCR + parsing telemetry into metadata (narrow setter, preserves other keys).
    await this.invoiceRepo.storeMetadataOcr(targetId, {
      ocr: buildOcrMeta(segment, response.processingTimeMs, response.parsing),
      parsing: buildParsingMeta(response.parsing, segment.pages),
    });

    // 3. Line items: bulk upsert canonical values (already keyed to DB columns).
    await this.persistLineItems(targetId, segment.canonical.line_items);
  }

  private async persistLineItems(
    invoiceId: string,
    lineItems: LineItemCanonical[],
  ): Promise<void> {
    if (lineItems.length === 0) return;

    const rows: Record<string, unknown>[] = [];
    for (const canon of lineItems) {
      // Fall back to item_code when description is missing. The old
      // strict "description required" filter silently dropped entire
      // line items on invoices where OCR captured the SKU/item code but
      // couldn't associate the description text on the next row (common
      // for multi-row table layouts — e.g. the PAC invoice's
      // `TP0560 / TP GIRL CUSTOM PLAID SOCKS` two-line format).
      // A visible row with just the item code is recoverable at review;
      // a dropped row is invisible to the user.
      const rawDescription = canon.description?.toString().trim();
      const fallbackCode = canon.item_code?.toString().trim();
      const description = rawDescription || fallbackCode || null;
      const hasAnyNumericSignal =
        canon.quantity != null ||
        canon.unit_price != null ||
        canon.extended_price != null;
      if (!description && !hasAnyNumericSignal) continue;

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
        description,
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
// Helpers — telemetry assembly (storage shape stays as-is from OCR)
// ---------------------------------------------------------------------------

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
    document_type: segment.canonical.document_type,
    is_invoice_confidence: segment.canonical.is_invoice_confidence,
  };
}

function buildParsingMeta(
  parsing: ParseAndExtractResponse["parsing"],
  pages: { start: number; end: number },
): Record<string, unknown> {
  return {
    method: "smart_extract",
    page_count: parsing.pageCount,
    tables_found: parsing.tablesFound,
    source_pages: { start: pages.start, end: pages.end },
  };
}
