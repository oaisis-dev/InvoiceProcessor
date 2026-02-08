"""Step 4: Data validation of extracted invoice data.

Adapted from backend/Vendor_Processing/preprocessor.py:87-131.
"""

from __future__ import annotations

from src.domain.exceptions import InvoiceValidationError
from src.domain.models import InvoiceRecord
from src.utils.logging import get_logger

logger = get_logger(__name__)

REQUIRED_INVOICE_FIELDS = ["number", "date", "total"]
REQUIRED_VENDOR_FIELDS = ["name"]
REQUIRED_ITEM_FIELDS = ["description", "extended_price"]


class ValidateStep:
    stage_name = "validation"
    progress_weight = 10

    async def should_run(self, invoice: InvoiceRecord) -> bool:
        return not invoice.metadata.get("validated", False)

    async def execute(self, invoice: InvoiceRecord) -> InvoiceRecord:
        errors: list[str] = []

        invoice_info = invoice.metadata.get("Invoice Information", {})
        vendor_info = invoice.metadata.get("Vendor Information", {})
        line_items = invoice.metadata.get("line_items", [])

        # Validate invoice header fields
        for field in REQUIRED_INVOICE_FIELDS:
            val = invoice_info.get(field)
            if val is None or str(val).strip() == "":
                errors.append(f"Missing invoice field: {field}")

        # Validate vendor fields
        for field in REQUIRED_VENDOR_FIELDS:
            val = vendor_info.get(field)
            if val is None or str(val).strip() == "":
                errors.append(f"Missing vendor field: {field}")

        if errors:
            error_msg = "; ".join(errors)
            logger.warning("Validation failed for invoice %s: %s", invoice.id, error_msg)
            raise InvoiceValidationError(error_msg)

        invoice.metadata["validated"] = True
        logger.info("Validation passed for invoice %s", invoice.id)
        return invoice
