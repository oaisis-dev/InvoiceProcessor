"""Step 1: PDF rotation detection and correction."""

from __future__ import annotations

from src.domain.models import InvoiceRecord
from src.ports.storage import FileStorage
from src.repositories.invoice_repo import InvoiceRepository
from src.utils.logging import get_logger
from src.utils.pdf import auto_rotate

logger = get_logger(__name__)


class RotatePdfStep:
    stage_name = "rotate_pdf"
    progress_weight = 5

    def __init__(self, storage: FileStorage, invoice_repo: InvoiceRepository) -> None:
        self._storage = storage
        self._invoice_repo = invoice_repo

    async def should_run(self, invoice: InvoiceRecord) -> bool:
        return not invoice.metadata.get("rotation_checked", False)

    async def execute(self, invoice: InvoiceRecord) -> InvoiceRecord:
        pdf_bytes = await self._storage.download(invoice.stored_path)
        rotated_bytes, was_rotated = auto_rotate(pdf_bytes)

        if was_rotated:
            await self._storage.upload(
                invoice.stored_path, rotated_bytes, "application/pdf"
            )
            logger.info("Uploaded rotated PDF for invoice %s", invoice.id)

        invoice.metadata["rotation_checked"] = True
        invoice.metadata["was_rotated"] = was_rotated
        self._invoice_repo.update_metadata(
            invoice.id, {"rotation_checked": True, "was_rotated": was_rotated}
        )
        return invoice
