/**
 * InvoicePipeline -- runs steps, handles idempotency, crash recovery.
 *
 * Translated from backend/worker-invoice-processor/src/pipeline/orchestrator.py
 */

import {
  InvoiceStatus,
  type InvoiceRecord,
  type InvoiceRepository,
  type ProcessingJobRepository,
} from "@invoiceprocessor/shared";

import {
  InvoiceValidationError,
  PermanentError,
  RetryableError,
} from "../domain/exceptions.js";
import type { PipelineStep } from "./step.js";
import { ProgressTracker } from "./progress.js";

const TERMINAL_STATUSES = new Set<string>([
  InvoiceStatus.ready_for_review,
  InvoiceStatus.approved,
  InvoiceStatus.exported,
]);

export interface InvoicePipelineOptions {
  steps: PipelineStep[];
  invoiceRepo: InvoiceRepository;
  jobRepo: ProcessingJobRepository;
  stepTimeout?: number;
  staleLockMinutes?: number;
}

export class InvoicePipeline {
  private readonly steps: PipelineStep[];
  private readonly invoiceRepo: InvoiceRepository;
  private readonly jobRepo: ProcessingJobRepository;
  private readonly stepTimeout: number;
  private readonly staleLockMinutes: number;

  constructor(options: InvoicePipelineOptions) {
    this.steps = options.steps;
    this.invoiceRepo = options.invoiceRepo;
    this.jobRepo = options.jobRepo;
    this.stepTimeout = options.stepTimeout ?? 300_000; // 5 minutes in ms
    this.staleLockMinutes = options.staleLockMinutes ?? 15;
  }

  /**
   * Process a single invoice through the full pipeline.
   */
  async process(
    invoiceId: string,
    _orgId: string,
    attempt: number = 1,
  ): Promise<void> {
    // 1. Load invoice from DB
    let invoice: InvoiceRecord | null =
      await this.invoiceRepo.getById(invoiceId);
    if (!invoice) {
      throw new PermanentError(`Invoice ${invoiceId} not found`);
    }

    // 2. Guard: skip if already in terminal state
    if (TERMINAL_STATUSES.has(invoice.status)) {
      return;
    }

    // 3. Release stale locks from crashed workers
    await this.jobRepo.releaseStaleLocks(invoiceId, this.staleLockMinutes);

    // 4. Acquire processing lock
    const jobId = await this.jobRepo.acquireLock(invoiceId, attempt);
    if (!jobId) {
      return; // already being processed
    }

    // 5. Set status to processing
    await this.invoiceRepo.updateStatus(invoiceId, InvoiceStatus.processing);

    const progress = new ProgressTracker(this.invoiceRepo);

    try {
      // 6. Run each step
      for (const step of this.steps) {
        const shouldRun = await step.shouldRun(invoice);
        if (!shouldRun) {
          await progress.advance(invoiceId, step.progressWeight);
          continue;
        }

        // Write processing stage to DB (crash-safety breadcrumb)
        await this.invoiceRepo.updateProcessingStage(
          invoiceId,
          step.stageName,
        );
        await this.jobRepo.updateStage(jobId, step.stageName);

        // Per-step timeout (timer is cleared on completion to avoid leaks)
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                new RetryableError(
                  `Step '${step.stageName}' timed out after ${this.stepTimeout}ms`,
                ),
              ),
            this.stepTimeout,
          );
        });

        try {
          invoice = await Promise.race([
            step.execute(invoice),
            timeoutPromise,
          ]);
        } finally {
          clearTimeout(timer);
        }

        await progress.advance(invoiceId, step.progressWeight);
      }

      // 7. On completion — set ready_for_review.
      //    If quality score is 100 with no issues, mark as "processed"
      //    (clean extraction, no review needed). Otherwise note the reason.
      await this.invoiceRepo.updateStatus(
        invoiceId,
        InvoiceStatus.ready_for_review,
      );
      await this.invoiceRepo.setProcessedAt(invoiceId);
      await this.jobRepo.complete(jobId);
      await progress.complete(invoiceId);

      // 7b. Tag the invoice with its review reason based on quality score.
      try {
        await this.tagReviewReason(invoiceId);
      } catch {
        // Non-fatal
      }
    } catch (err) {
      if (err instanceof InvoiceValidationError) {
        // 8. Validation error -- set ready_for_review with error message
        await this.invoiceRepo.updateStatus(
          invoiceId,
          InvoiceStatus.ready_for_review,
          String(err),
        );
        await this.invoiceRepo.setProcessedAt(invoiceId);
        await this.jobRepo.complete(jobId);
        await progress.complete(invoiceId);
      } else if (err instanceof RetryableError) {
        // 9. Transient error -- set status to queued, re-throw for retry
        await this.invoiceRepo.updateStatus(
          invoiceId,
          InvoiceStatus.queued,
          String(err),
        );
        await this.jobRepo.fail(jobId, String(err));
        throw err;
      } else {
        // 10. Unexpected error -- try to record failure
        const message = err instanceof Error ? err.message : String(err);
        try {
          await this.invoiceRepo.updateStatus(
            invoiceId,
            InvoiceStatus.failed,
            message,
          );
          await this.jobRepo.fail(jobId, message);
        } catch (dbErr) {
          throw new RetryableError(
            `Original: ${message}; DB also failed: ${dbErr}`,
          );
        }
      }
    }
  }

  /**
   * Tag the invoice with a review_reason in metadata based on quality score
   * and the org's auto-approve threshold.
   *
   * - score >= threshold, no blocking issues → review_reason: "processed"
   * - score < threshold or issues → review_reason: "needs_review" + details
   */
  private async tagReviewReason(invoiceId: string): Promise<void> {
    const invoice = await this.invoiceRepo.getById(invoiceId);
    if (!invoice || invoice.status !== InvoiceStatus.ready_for_review) return;

    const metadata = (invoice.metadata as Record<string, unknown>) ?? {};
    const confidence = invoice.confidence_scores as Record<string, unknown> | null;
    const reasons: string[] = [];

    // Get org threshold (defaults to 95 if not set)
    const orgSettings = await this.invoiceRepo.getOrgSettings(invoiceId);
    const threshold = orgSettings.auto_approve_threshold;

    // Check blocking conditions
    if (invoice.has_total_mismatch) reasons.push("Total mismatch");
    if (invoice.is_non_invoice) reasons.push("Not an invoice");
    if (invoice.duplicate_status === "suspected") reasons.push("Suspected duplicate");
    if (invoice.error_message) reasons.push("Validation errors");
    if (!invoice.vendor_name) reasons.push("Missing vendor name");
    if (!invoice.invoice_number) reasons.push("Missing invoice number");
    if (invoice.total_amount == null) reasons.push("Missing total amount");

    // Get quality score
    let score: number | null = null;
    if (confidence && typeof confidence.ocr === "number") {
      score = confidence.ocr * 100;
    }
    if (typeof metadata.ocr_quality_score === "number") {
      score = metadata.ocr_quality_score;
    }

    // Check quality issues
    const qualityIssues = metadata.ocr_quality_issues;
    if (Array.isArray(qualityIssues) && qualityIssues.length > 0) {
      reasons.push("Quality issues detected");
    }

    if (score !== null && score < threshold) {
      reasons.push(`Quality score: ${Math.round(score)}/${threshold}`);
    }

    const reviewReason = reasons.length === 0 ? "processed" : "needs_review";

    await this.invoiceRepo.updateMetadata(invoiceId, {
      ...metadata,
      review_reason: reviewReason,
      review_details: reasons.length > 0 ? reasons : undefined,
      quality_threshold_used: threshold,
    });
  }
}
