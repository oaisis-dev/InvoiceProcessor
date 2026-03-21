"""Step 2: OCR via Vision API provider."""

from __future__ import annotations

from shared.models import InvoiceRecord
from shared.repositories.invoice_repo import InvoiceRepository

from src.ports.ocr import OcrProvider
from src.ports.storage import FileStorage
from src.utils.logging import get_logger

logger = get_logger(__name__)


class OcrStep:
    stage_name = "ocr"
    progress_weight = 28

    def __init__(
        self,
        storage: FileStorage,
        ocr_provider: OcrProvider,
        invoice_repo: InvoiceRepository,
    ) -> None:
        self._storage = storage
        self._ocr = ocr_provider
        self._invoice_repo = invoice_repo

    async def should_run(self, invoice: InvoiceRecord) -> bool:
        return not invoice.raw_text

    async def execute(self, invoice: InvoiceRecord) -> InvoiceRecord:
        # Use in-memory bytes from RotatePdfStep if available, else download
        pdf_bytes = invoice.pdf_bytes or await self._storage.download(invoice.stored_path)
        result = await self._ocr.extract_text(pdf_bytes)

        self._invoice_repo.store_raw_text(invoice.id, result.raw_text, result.confidence)

        invoice.raw_text = result.raw_text
        invoice.page_texts = result.page_texts
        invoice.page_confidences = result.page_confidences
        invoice.confidence_scores = {
            "ocr": result.confidence,
            "page_confidences": result.page_confidences,
        }
        logger.info(
            "OCR complete for invoice %s: %d chars, confidence=%.2f",
            invoice.id,
            len(result.raw_text),
            result.confidence,
        )
        return invoice
