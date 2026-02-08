from __future__ import annotations

from unittest.mock import MagicMock

import pytest

from src.domain.enums import InvoiceStatus, Source
from src.domain.exceptions import InvoiceValidationError
from src.domain.models import InvoiceRecord, LineItem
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


def _make_line_item(**overrides: object) -> LineItem:
    defaults = {
        "id": "li-001",
        "invoice_id": "inv-001",
        "sort_order": 1,
        "description": "Test Item",
        "extended_price": 10.00,
    }
    defaults.update(overrides)
    return LineItem(**defaults)  # type: ignore[arg-type]


def _make_repos(line_items: list[LineItem] | None = None) -> tuple[MagicMock, MagicMock]:
    invoice_repo = MagicMock()
    line_item_repo = MagicMock()
    line_item_repo.get_by_invoice_id.return_value = line_items or []
    return invoice_repo, line_item_repo


class TestValidateStep:
    @pytest.mark.asyncio
    async def test_should_run_true_when_not_validated(self) -> None:
        invoice_repo, line_item_repo = _make_repos()
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice()
        assert await step.should_run(invoice) is True

    @pytest.mark.asyncio
    async def test_should_run_false_when_already_validated(self) -> None:
        invoice_repo, line_item_repo = _make_repos()
        step = ValidateStep(invoice_repo, line_item_repo)
        metadata = {
            "Invoice Information": {"number": "1"},
            "validated": True,
        }
        invoice = _make_invoice(metadata=metadata)
        assert await step.should_run(invoice) is False

    @pytest.mark.asyncio
    async def test_execute_passes_valid_invoice(self) -> None:
        invoice_repo, line_item_repo = _make_repos()
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice()
        result = await step.execute(invoice)
        assert result.metadata["validated"] is True
        invoice_repo.update_metadata.assert_called_once_with(
            "inv-001", {"validated": True}
        )

    @pytest.mark.asyncio
    async def test_execute_raises_on_missing_invoice_number(self) -> None:
        invoice_repo, line_item_repo = _make_repos()
        step = ValidateStep(invoice_repo, line_item_repo)
        metadata = {
            "Invoice Information": {"date": "2025-01-01", "total": "100"},
            "Vendor Information": {"name": "Vendor"},
        }
        invoice = _make_invoice(metadata=metadata)

        with pytest.raises(InvoiceValidationError, match="Missing invoice field: number"):
            await step.execute(invoice)

    @pytest.mark.asyncio
    async def test_execute_raises_on_missing_vendor_name(self) -> None:
        invoice_repo, line_item_repo = _make_repos()
        step = ValidateStep(invoice_repo, line_item_repo)
        metadata = {
            "Invoice Information": {"number": "1", "date": "2025-01-01", "total": "100"},
            "Vendor Information": {},
        }
        invoice = _make_invoice(metadata=metadata)

        with pytest.raises(InvoiceValidationError, match="Missing vendor field: name"):
            await step.execute(invoice)

    @pytest.mark.asyncio
    async def test_execute_validates_line_items_from_db(self) -> None:
        items = [
            _make_line_item(description="Good item", extended_price=10.0),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice()
        result = await step.execute(invoice)
        assert result.metadata["validated"] is True
        line_item_repo.get_by_invoice_id.assert_called_once_with("inv-001")

    @pytest.mark.asyncio
    async def test_execute_raises_on_missing_line_item_description(self) -> None:
        items = [
            _make_line_item(description=None, extended_price=10.0),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice()

        with pytest.raises(InvoiceValidationError, match="Line item 1: missing description"):
            await step.execute(invoice)

    @pytest.mark.asyncio
    async def test_execute_raises_on_missing_line_item_extended_price(self) -> None:
        items = [
            _make_line_item(description="Item", extended_price=None),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice()

        with pytest.raises(InvoiceValidationError, match="Line item 1: missing extended_price"):
            await step.execute(invoice)
