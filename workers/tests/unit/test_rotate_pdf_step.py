from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from src.domain.enums import InvoiceStatus, Source
from src.domain.models import InvoiceRecord
from src.pipeline.steps.rotate_pdf import RotatePdfStep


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


def _make_deps() -> tuple[AsyncMock, MagicMock]:
    storage = AsyncMock()
    storage.download.return_value = b"%PDF-fake-content"
    invoice_repo = MagicMock()
    return storage, invoice_repo


class TestRotatePdfStep:
    @pytest.mark.asyncio
    async def test_should_run_true_when_not_checked(self) -> None:
        storage, invoice_repo = _make_deps()
        step = RotatePdfStep(storage, invoice_repo)
        invoice = _make_invoice()
        assert await step.should_run(invoice) is True

    @pytest.mark.asyncio
    async def test_should_run_false_when_already_checked(self) -> None:
        storage, invoice_repo = _make_deps()
        step = RotatePdfStep(storage, invoice_repo)
        invoice = _make_invoice(metadata={"rotation_checked": True})
        assert await step.should_run(invoice) is False

    @pytest.mark.asyncio
    @patch("src.pipeline.steps.rotate_pdf.auto_rotate")
    async def test_no_rotation_stores_original_bytes(self, mock_rotate: MagicMock) -> None:
        mock_rotate.return_value = (b"%PDF-fake-content", False)
        storage, invoice_repo = _make_deps()
        step = RotatePdfStep(storage, invoice_repo)
        invoice = _make_invoice()

        result = await step.execute(invoice)

        storage.upload.assert_not_called()
        assert result.pdf_bytes == b"%PDF-fake-content"
        assert result.metadata["rotation_checked"] is True
        assert result.metadata["was_rotated"] is False

    @pytest.mark.asyncio
    @patch("src.pipeline.steps.rotate_pdf.auto_rotate")
    async def test_rotation_stores_corrected_bytes_in_memory(self, mock_rotate: MagicMock) -> None:
        mock_rotate.return_value = (b"%PDF-rotated", True)
        storage, invoice_repo = _make_deps()
        step = RotatePdfStep(storage, invoice_repo)
        invoice = _make_invoice()

        result = await step.execute(invoice)

        # Original in GCS is never overwritten
        storage.upload.assert_not_called()
        # Corrected bytes stored in-memory for OCR
        assert result.pdf_bytes == b"%PDF-rotated"
        assert result.metadata["was_rotated"] is True

    @pytest.mark.asyncio
    @patch("src.pipeline.steps.rotate_pdf.auto_rotate")
    async def test_persists_metadata_to_db(self, mock_rotate: MagicMock) -> None:
        mock_rotate.return_value = (b"%PDF-fake-content", False)
        storage, invoice_repo = _make_deps()
        step = RotatePdfStep(storage, invoice_repo)
        invoice = _make_invoice()

        await step.execute(invoice)

        invoice_repo.update_metadata.assert_called_once_with(
            "inv-001", {"rotation_checked": True, "was_rotated": False}
        )
