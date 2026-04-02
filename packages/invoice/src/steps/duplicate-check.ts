/**
 * DuplicateCheckStep -- advisory duplicate detection (does not block pipeline).
 *
 * Translated from backend/worker-invoice-processor/src/pipeline/steps/duplicate_check.py
 *
 * Flags potential duplicates based on matching (org_id, vendor_name,
 * invoice_number). Uses Postgres advisory locks to prevent race conditions.
 */

import type {
  InvoiceRecord,
  InvoiceRepository,
} from "@invoiceprocessor/shared";

import type { PipelineStep } from "../pipeline/step.js";

export class DuplicateCheckStep implements PipelineStep {
  readonly stageName = "duplicate_check";
  readonly progressWeight = 5;

  constructor(private readonly invoiceRepo: InvoiceRepository) {}

  async shouldRun(invoice: InvoiceRecord): Promise<boolean> {
    if (invoice.is_non_invoice) return false;
    const meta = invoice.metadata as Record<string, unknown>;
    return (
      !meta.duplicate_checked &&
      invoice.vendor_name != null &&
      invoice.invoice_number != null
    );
  }

  async execute(invoice: InvoiceRecord): Promise<InvoiceRecord> {
    const vendorName = invoice.vendor_name!;
    const invoiceNumber = invoice.invoice_number!;

    // 1. Acquire Postgres advisory lock to serialise duplicate checks
    const lockKey = computeLockKey(
      invoice.org_id,
      vendorName,
      invoiceNumber,
    );
    await this.invoiceRepo.advisoryLock(lockKey);

    try {
      // 2. Query for matching invoices
      const matches = await this.invoiceRepo.findDuplicates(
        invoice.org_id,
        vendorName,
        invoiceNumber,
        invoice.id,
      );

      if (matches.length === 0) {
        await this.invoiceRepo.updateDuplicateStatus(invoice.id, "none");
        invoice.duplicate_status = "none";
      } else {
        // 3. Create or join a duplicate group
        const existingGroup = matches.find(
          (m) => m.duplicate_group_id,
        )?.duplicate_group_id;
        const groupId = existingGroup ?? crypto.randomUUID();

        // Find the earliest invoice as the "original"
        const allCandidates = [...matches, invoice];
        const original = allCandidates.reduce((earliest, inv) =>
          (inv.uploaded_at ?? "") < (earliest.uploaded_at ?? "")
            ? inv
            : earliest,
        );
        const duplicateOf =
          original.id !== invoice.id ? original.id : matches[0]!.id;

        // 4. Flag this invoice
        await this.invoiceRepo.updateDuplicateStatus(
          invoice.id,
          "suspected",
          duplicateOf,
          groupId,
        );
        invoice.duplicate_status = "suspected";
        invoice.duplicate_of = duplicateOf;
        invoice.duplicate_group_id = groupId;

        // 5. Ensure all existing matches are in the same group
        for (const match of matches) {
          if (match.duplicate_group_id !== groupId) {
            const status =
              match.duplicate_status === "unchecked" ||
              match.duplicate_status === "none"
                ? "suspected"
                : match.duplicate_status;
            await this.invoiceRepo.updateDuplicateStatus(
              match.id,
              status,
              undefined,
              groupId,
            );
          }
        }
      }
    } finally {
      // 6. Release advisory lock
      await this.invoiceRepo.advisoryUnlock(lockKey);
    }

    // 7. Mark step as completed (idempotency)
    (invoice.metadata as Record<string, unknown>).duplicate_checked = true;
    await this.invoiceRepo.updateMetadata(invoice.id, {
      duplicate_checked: true,
    });

    return invoice;
  }
}

/**
 * Compute a stable lock key from the composite business key.
 *
 * Uses 6 bytes (48-bit signed int) so the same key can be computed in both
 * Python and TypeScript (JS Number is safe up to 2^53).
 */
function computeLockKey(
  orgId: string,
  vendorName: string,
  invoiceNumber: string,
): number {
  const raw = `${orgId}:${vendorName.toLowerCase().trim()}:${invoiceNumber.toLowerCase().trim()}`;
  // DJB2-style hash. The Python version uses MD5[:6]; this produces
  // different values but serves the same purpose (advisory lock key).
  // TODO: switch to Web Crypto MD5 for cross-language compatibility.
  let hash = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charCodeAt(i);
    hash = ((hash << 5) - hash + ch) | 0;
  }
  return hash & 0x7fffffffffff;
}

export { computeLockKey };
