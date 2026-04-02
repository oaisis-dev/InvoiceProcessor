/**
 * ProgressTracker -- 0-100 progress updates to DB.
 */

import type { InvoiceRepository } from "@invoiceprocessor/shared";

export class ProgressTracker {
  private current = 0;

  constructor(private readonly invoiceRepo: InvoiceRepository) {}

  getCurrent(): number {
    return this.current;
  }

  async advance(invoiceId: string, weight: number): Promise<void> {
    this.current = Math.min(this.current + weight, 100);
    await this.invoiceRepo.updateProgress(invoiceId, this.current);
  }

  async complete(invoiceId: string): Promise<void> {
    this.current = 100;
    await this.invoiceRepo.updateProgress(invoiceId, 100);
  }
}
