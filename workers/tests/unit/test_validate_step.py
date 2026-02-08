from __future__ import annotations

import pytest

from src.domain.enums import InvoiceStatus, Source
from src.domain.exceptions import InvoiceValidationError
from src.domain.models import InvoiceRecord
from src.pipeline.steps.validate import ValidateStep


def _make_invoice(**overrides: object) -> InvoiceRecord:
    defaults = {
        "id": "inv-001",
        "org_id": "org-001",
        "status": InvoiceStatus.processing,
        "source": Source.web_upload,
        "original_filename": "test.pdf",
        "stored_path": "invoices/inv-001/test.pdf",
        "metadata": {
            "Invoice Information": {"number": "INV-123", "date": "2025-01-01", "total": "100.00"},
            "Vendor Information": {"name": "Test Vendor"},
            "Customer Information": {"name": "Test Customer"},
        },
    }
    defaults.update(overrides)
    return InvoiceRecord(**defaults)  # type: ignore[arg-type]


class TestValidateStep:
    @pytest.mark.asyncio
    async def test_should_run_true_when_not_validated(self) -> None:
        step = ValidateStep()
        invoice = _make_invoice()
        assert await step.should_run(invoice) is True

    @pytest.mark.asyncio
    async def test_should_run_false_when_already_validated(self) -> None:
        step = ValidateStep()
        metadata = {
            "Invoice Information": {"number": "1"},
            "validated": True,
        }
        invoice = _make_invoice(metadata=metadata)
        assert await step.should_run(invoice) is False

    @pytest.mark.asyncio
    async def test_execute_passes_valid_invoice(self) -> None:
        step = ValidateStep()
        invoice = _make_invoice()
        result = await step.execute(invoice)
        assert result.metadata["validated"] is True

    @pytest.mark.asyncio
    async def test_execute_raises_on_missing_invoice_number(self) -> None:
        step = ValidateStep()
        metadata = {
            "Invoice Information": {"date": "2025-01-01", "total": "100"},
            "Vendor Information": {"name": "Vendor"},
        }
        invoice = _make_invoice(metadata=metadata)

        with pytest.raises(InvoiceValidationError, match="Missing invoice field: number"):
            await step.execute(invoice)

    @pytest.mark.asyncio
    async def test_execute_raises_on_missing_vendor_name(self) -> None:
        step = ValidateStep()
        metadata = {
            "Invoice Information": {"number": "1", "date": "2025-01-01", "total": "100"},
            "Vendor Information": {},
        }
        invoice = _make_invoice(metadata=metadata)

        with pytest.raises(InvoiceValidationError, match="Missing vendor field: name"):
            await step.execute(invoice)
