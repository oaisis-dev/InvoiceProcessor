"""Step 3.5: Document type verification.

Runs after ExtractStep to determine whether the document is an invoice.
If the document is identified as a non-invoice (menu, packing slip, PO,
receipt, etc.), downstream invoice-only steps (DuplicateCheck, Classify,
Validate) are skipped via their should_run() guards.

Detection uses two layers:
1. LLM document_type classification (set during extraction)
2. Heuristic fallback: all key invoice fields missing
"""

from __future__ import annotations

from typing import Any

from src.domain.models import InvoiceRecord
from src.repositories.invoice_repo import InvoiceRepository
from src.utils.logging import get_logger

logger = get_logger(__name__)

# Document types that are definitively not invoices.
NON_INVOICE_TYPES = {
    "receipt",
    "packing_slip",
    "purchase_order",
    "menu",
    "statement",
    "credit_memo",
    "other",
}

# Below this confidence, an "invoice" classification is treated as suspect.
LOW_CONFIDENCE_THRESHOLD = 0.3


class VerifyDocumentStep:
    stage_name = "verification"
    progress_weight = 5

    def __init__(self, invoice_repo: InvoiceRepository) -> None:
        self._invoice_repo = invoice_repo

    async def should_run(self, invoice: InvoiceRecord) -> bool:
        return not invoice.metadata.get("document_verified", False)

    async def execute(self, invoice: InvoiceRecord) -> InvoiceRecord:
        is_non_invoice = self._check_non_invoice(invoice)

        # Persist flag to DB
        self._invoice_repo.update_non_invoice_flag(invoice.id, is_non_invoice)
        invoice.is_non_invoice = is_non_invoice

        metadata_updates: dict[str, Any] = {"document_verified": True}

        if is_non_invoice:
            doc_type = str(invoice.metadata.get("document_type", "unknown")).lower()
            confidence = float(invoice.metadata.get("is_invoice_confidence", 0.0))
            type_label = (
                "a non-invoice document"
                if doc_type in ("other", "unknown")
                else f"a {doc_type.replace('_', ' ')}"
            )
            recommendation: dict[str, Any] = {
                "type": "non_invoice_detected",
                "message": (
                    f"This document appears to be {type_label}, "
                    f"not an invoice. "
                    f"You can override this and manually enter the data."
                ),
                "document_type": doc_type,
                "is_invoice_confidence": confidence,
            }
            metadata_updates["is_non_invoice"] = True
            metadata_updates["non_invoice_recommendation"] = recommendation
            logger.warning(
                "Non-invoice detected for %s: type=%s, confidence=%.2f",
                invoice.id,
                doc_type,
                confidence,
            )
        else:
            metadata_updates["is_non_invoice"] = False
            logger.info("Document verified as invoice for %s", invoice.id)

        self._invoice_repo.update_metadata(invoice.id, metadata_updates)
        invoice.metadata.update(metadata_updates)

        return invoice

    @staticmethod
    def _check_non_invoice(invoice: InvoiceRecord) -> bool:
        """Determine whether the document is a non-invoice.

        Signal 1: LLM classified document_type as a non-invoice type.
        Signal 2: LLM says "invoice" but with very low confidence.
        Signal 3: ALL key invoice fields are missing (heuristic fallback).
        """
        doc_type = str(invoice.metadata.get("document_type", "invoice")).lower()
        confidence = float(invoice.metadata.get("is_invoice_confidence", 1.0))

        # Signal 1: LLM explicitly classified as non-invoice
        if doc_type in NON_INVOICE_TYPES:
            return True

        # Signal 2: "invoice" but very low confidence
        if confidence < LOW_CONFIDENCE_THRESHOLD:
            return True

        # Signal 3: Heuristic — ALL key fields missing
        invoice_info = invoice.metadata.get("Invoice Information", {})
        vendor_info = invoice.metadata.get("Vendor Information", {})
        has_number = bool(invoice_info.get("number"))
        has_total = bool(invoice_info.get("total"))
        has_vendor = bool(vendor_info.get("name"))
        has_date = bool(invoice_info.get("date"))

        if not has_number and not has_total and not has_vendor and not has_date:
            return True

        return False
