"""Step 3.5: Duplicate invoice detection (advisory — does not block pipeline).

Runs between ExtractStep and ValidateStep. Flags potential duplicates
based on matching (org_id, vendor_name, invoice_number) but never blocks
the pipeline — the invoice continues to ready_for_review with a
duplicate_status flag for the user to resolve.
"""

from __future__ import annotations

from datetime import datetime
from hashlib import md5
from uuid import uuid4

from src.domain.models import InvoiceRecord
from src.repositories.invoice_repo import InvoiceRepository
from src.utils.logging import get_logger

logger = get_logger(__name__)


class DuplicateCheckStep:
    stage_name = "duplicate_check"
    progress_weight = 5

    def __init__(self, invoice_repo: InvoiceRepository) -> None:
        self._invoice_repo = invoice_repo

    async def should_run(self, invoice: InvoiceRecord) -> bool:
        """Skip if non-invoice, already checked, or key fields missing."""
        if invoice.is_non_invoice:
            return False
        return (
            not invoice.metadata.get("duplicate_checked", False)
            and invoice.vendor_name is not None
            and invoice.invoice_number is not None
        )

    async def execute(self, invoice: InvoiceRecord) -> InvoiceRecord:
        assert invoice.vendor_name is not None  # guaranteed by should_run
        assert invoice.invoice_number is not None

        # 1. Acquire Postgres advisory lock to serialise duplicate checks
        #    for the same (org, vendor, invoice#) — prevents race conditions.
        lock_key = self._compute_lock_key(
            invoice.org_id, invoice.vendor_name, invoice.invoice_number
        )
        self._invoice_repo.advisory_lock(lock_key)

        try:
            # 2. Query for matching invoices
            matches = self._invoice_repo.find_duplicates(
                org_id=invoice.org_id,
                vendor_name=invoice.vendor_name,
                invoice_number=invoice.invoice_number,
                exclude_id=invoice.id,
            )

            if not matches:
                self._invoice_repo.update_duplicate_status(
                    invoice.id, status="none"
                )
                invoice.duplicate_status = "none"
                logger.info("No duplicates found for invoice %s", invoice.id)
            else:
                # 3. Create or join a duplicate group
                existing_group = next(
                    (
                        m.duplicate_group_id
                        for m in matches
                        if m.duplicate_group_id
                    ),
                    None,
                )
                group_id = existing_group or str(uuid4())

                # Find the earliest invoice as the "original"
                all_candidates = [*matches, invoice]
                _max_dt = datetime.max
                original = min(
                    all_candidates,
                    key=lambda inv: inv.uploaded_at or _max_dt,
                )
                duplicate_of = (
                    original.id if original.id != invoice.id else matches[0].id
                )

                # 4. Flag this invoice
                self._invoice_repo.update_duplicate_status(
                    invoice.id,
                    status="suspected",
                    duplicate_of=duplicate_of,
                    duplicate_group_id=group_id,
                )
                invoice.duplicate_status = "suspected"
                invoice.duplicate_of = duplicate_of
                invoice.duplicate_group_id = group_id

                # 5. Ensure all existing matches are in the same group
                for match in matches:
                    if match.duplicate_group_id != group_id:
                        self._invoice_repo.update_duplicate_status(
                            match.id,
                            duplicate_group_id=group_id,
                            status=(
                                match.duplicate_status
                                if match.duplicate_status
                                not in ("unchecked", "none")
                                else "suspected"
                            ),
                        )

                logger.warning(
                    "Duplicate detected for invoice %s: matches %d existing "
                    "invoice(s) (group=%s)",
                    invoice.id,
                    len(matches),
                    group_id,
                )
        finally:
            # 6. Release advisory lock
            self._invoice_repo.advisory_unlock(lock_key)

        # 7. Mark step as completed (idempotency)
        invoice.metadata["duplicate_checked"] = True
        self._invoice_repo.update_metadata(
            invoice.id, {"duplicate_checked": True}
        )

        return invoice

    @staticmethod
    def _compute_lock_key(
        org_id: str, vendor_name: str, invoice_number: str
    ) -> int:
        """Compute a stable lock key from the composite business key.

        Uses 6 bytes (48-bit signed int) so the same key can be computed
        in both Python and TypeScript (JS Number is safe up to 2^53).
        See also: frontend/src/app/api/invoices/[id]/check-duplicate/route.ts
        """
        raw = (
            f"{org_id}:"
            f"{vendor_name.lower().strip()}:"
            f"{invoice_number.lower().strip()}"
        )
        digest = md5(raw.encode()).digest()[:6]  # noqa: S324
        return int.from_bytes(digest, byteorder="big", signed=True)
