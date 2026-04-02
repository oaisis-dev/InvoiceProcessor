/**
 * PipelineStep interface -- contract for all processing pipeline steps.
 */

import type { InvoiceRecord } from "@invoiceprocessor/shared";

export interface PipelineStep {
  /** Processing stage name (written to DB for crash recovery). */
  readonly stageName: string;

  /** Portion of the 0-100 progress scale this step represents. */
  readonly progressWeight: number;

  /** Whether this step should run for the given invoice (idempotency guard). */
  shouldRun(invoice: InvoiceRecord): Promise<boolean>;

  /** Execute the step, returning the (possibly mutated) invoice. */
  execute(invoice: InvoiceRecord): Promise<InvoiceRecord>;
}
