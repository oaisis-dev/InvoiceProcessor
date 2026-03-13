from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import pytest
from src.domain.enums import InvoiceStatus, Source
from src.domain.models import InvoiceRecord
from src.pipeline.steps.ocr import OcrStep
from src.ports.ocr import OcrResult


def _make_invoice(**overrides: object) -> InvoiceRecord:
    defaults = {
        "id": "inv-001",
        "org_id": "org-001",
        "status": InvoiceStatus.processing,
        "source": Source.web_upload,
        "original_filename": "test.pdf",
        "stored_path": "invoices/inv-001/test.pdf",
    }
    defaults.update(overrides)
    return InvoiceRecord(**defaults)  # type: ignore[arg-type]


def _make_deps() -> tuple[AsyncMock, AsyncMock, MagicMock]:
    storage = AsyncMock()
    storage.download.return_value = b"%PDF-fake-content"
    ocr_provider = AsyncMock()
    ocr_provider.extract_text.return_value = OcrResult(
        raw_text="INVOICE #123\nTotal: $100.00",
        page_count=1,
        confidence=0.95,
        page_texts=["INVOICE #123\nTotal: $100.00"],
    )
    invoice_repo = MagicMock()
    return storage, ocr_provider, invoice_repo


class TestOcrStep:
    @pytest.mark.asyncio
    async def test_should_run_true_when_no_raw_text(self) -> None:
        storage, ocr_provider, invoice_repo = _make_deps()
        step = OcrStep(storage, ocr_provider, invoice_repo)
        invoice = _make_invoice(raw_text=None)
        assert await step.should_run(invoice) is True

    @pytest.mark.asyncio
    async def test_should_run_false_when_raw_text_exists(self) -> None:
        storage, ocr_provider, invoice_repo = _make_deps()
        step = OcrStep(storage, ocr_provider, invoice_repo)
        invoice = _make_invoice(raw_text="some text")
        assert await step.should_run(invoice) is False

    @pytest.mark.asyncio
    async def test_stores_raw_text_in_db(self) -> None:
        storage, ocr_provider, invoice_repo = _make_deps()
        step = OcrStep(storage, ocr_provider, invoice_repo)
        invoice = _make_invoice()

        await step.execute(invoice)

        invoice_repo.store_raw_text.assert_called_once_with(
            "inv-001", "INVOICE #123\nTotal: $100.00", 0.95
        )

    @pytest.mark.asyncio
    async def test_updates_in_memory_record(self) -> None:
        storage, ocr_provider, invoice_repo = _make_deps()
        step = OcrStep(storage, ocr_provider, invoice_repo)
        invoice = _make_invoice()

        result = await step.execute(invoice)

        assert result.raw_text == "INVOICE #123\nTotal: $100.00"
        assert result.page_texts == ["INVOICE #123\nTotal: $100.00"]
        assert result.confidence_scores["ocr"] == 0.95
        assert "page_confidences" in result.confidence_scores
