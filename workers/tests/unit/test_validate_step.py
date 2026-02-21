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
        invoice_repo.update_metadata.assert_any_call(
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
    async def test_execute_passes_line_item_with_null_extended_price(self) -> None:
        """extended_price is optional — null should not block validation."""
        items = [
            _make_line_item(description="Item", extended_price=None),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice()

        result = await step.execute(invoice)
        assert result.metadata["validated"] is True


class TestTotalMismatchCheck:
    @pytest.mark.asyncio
    async def test_total_mismatch_stores_recommendation(self) -> None:
        items = [
            _make_line_item(id="li-1", description="A", extended_price=50.00),
            _make_line_item(id="li-2", description="B", extended_price=30.00),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(total_amount=100.00)

        result = await step.execute(invoice)

        recs = result.metadata["recommendations"]
        assert len(recs) == 1
        assert recs[0]["type"] == "total_mismatch"
        assert recs[0]["expected_total"] == 100.00
        assert recs[0]["computed_total"] == 80.00
        assert recs[0]["difference"] == 20.00
        invoice_repo.update_metadata.assert_any_call(
            "inv-001", {"recommendations": recs}
        )
        invoice_repo.update_has_total_mismatch.assert_called_once_with("inv-001", True)

    @pytest.mark.asyncio
    async def test_no_mismatch_no_recommendation(self) -> None:
        items = [
            _make_line_item(id="li-1", description="A", extended_price=60.00),
            _make_line_item(id="li-2", description="B", extended_price=40.00),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(total_amount=100.00)

        result = await step.execute(invoice)
        assert result.metadata["recommendations"] == []
        invoice_repo.update_has_total_mismatch.assert_called_once_with("inv-001", False)

    @pytest.mark.asyncio
    async def test_total_amount_null_skips_mismatch_check(self) -> None:
        items = [
            _make_line_item(description="A", extended_price=50.00),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(total_amount=None)

        result = await step.execute(invoice)
        assert result.metadata["recommendations"] == []

    @pytest.mark.asyncio
    async def test_no_line_items_skips_mismatch_check(self) -> None:
        invoice_repo, line_item_repo = _make_repos(line_items=[])
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(total_amount=100.00)

        result = await step.execute(invoice)
        assert result.metadata["recommendations"] == []

    @pytest.mark.asyncio
    async def test_all_null_extended_prices_skips_mismatch_check(self) -> None:
        items = [
            _make_line_item(id="li-1", description="A", extended_price=None),
            _make_line_item(id="li-2", description="B", extended_price=None),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(total_amount=100.00)

        result = await step.execute(invoice)
        assert result.metadata["recommendations"] == []
        assert result.metadata["validated"] is True

    @pytest.mark.asyncio
    async def test_floating_point_rounding(self) -> None:
        """3 x $33.33 = $99.99 should match total $99.99 exactly."""
        items = [
            _make_line_item(id=f"li-{i}", description=f"Item {i}", extended_price=33.33)
            for i in range(3)
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(total_amount=99.99)

        result = await step.execute(invoice)
        assert result.metadata["recommendations"] == []

    @pytest.mark.asyncio
    async def test_mismatch_stored_even_when_validation_errors_exist(self) -> None:
        items = [
            _make_line_item(description=None, extended_price=50.00),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(total_amount=100.00)

        with pytest.raises(InvoiceValidationError, match="missing description"):
            await step.execute(invoice)

        # Mismatch flag should still have been persisted before the raise
        invoice_repo.update_has_total_mismatch.assert_called_once_with("inv-001", True)
        invoice_repo.update_metadata.assert_any_call(
            "inv-001",
            {
                "recommendations": [
                    {
                        "type": "total_mismatch",
                        "message": (
                            "Invoice total is $100.00 but line items "
                            "sum to $50.00 (difference: $50.00)"
                        ),
                        "expected_total": 100.00,
                        "computed_total": 50.00,
                        "difference": 50.00,
                    }
                ]
            },
        )

    @pytest.mark.asyncio
    async def test_mismatch_with_partial_null_prices(self) -> None:
        """Null prices are skipped in sum; mismatch is still detected."""
        items = [
            _make_line_item(id="li-1", description="A", extended_price=50.00),
            _make_line_item(id="li-2", description="B", extended_price=None),
            _make_line_item(id="li-3", description="C", extended_price=30.00),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(total_amount=100.00)

        result = await step.execute(invoice)

        recs = result.metadata["recommendations"]
        assert len(recs) == 1
        assert recs[0]["expected_total"] == 100.00
        assert recs[0]["computed_total"] == 80.00
        assert result.metadata["validated"] is True

    @pytest.mark.asyncio
    async def test_no_mismatch_when_per_line_tax_covers_gap(self) -> None:
        """Per-line tax_amount is included in computed total."""
        items = [
            _make_line_item(id="li-1", description="A", extended_price=81.54, tax_amount=6.73),
            _make_line_item(id="li-2", description="B", extended_price=125.00, tax_amount=10.31),
            _make_line_item(id="li-3", description="C", extended_price=50.00, tax_amount=4.13),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(total_amount=277.71)

        result = await step.execute(invoice)
        assert result.metadata["recommendations"] == []

    @pytest.mark.asyncio
    async def test_header_tax_fallback_resolves_mismatch(self) -> None:
        """When no per-line tax exists, header-level tax is used as fallback."""
        items = [
            _make_line_item(id="li-1", description="A", extended_price=80.00),
            _make_line_item(id="li-2", description="B", extended_price=20.00),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(
            total_amount=110.00,
            metadata={
                "Invoice Information": {
                    "number": "INV-123",
                    "date": "2025-01-01",
                    "total": "110.00",
                    "tax": "10.00",
                },
                "Vendor Information": {"name": "Test Vendor"},
                "Customer Information": {"name": "Test Customer"},
            },
        )

        result = await step.execute(invoice)
        assert result.metadata["recommendations"] == []

    @pytest.mark.asyncio
    async def test_header_tax_fallback_skipped_when_per_line_tax_exists(self) -> None:
        """Header-level tax is NOT added when per-line tax is already present."""
        items = [
            _make_line_item(id="li-1", description="A", extended_price=80.00, tax_amount=5.00),
            _make_line_item(id="li-2", description="B", extended_price=20.00),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(
            total_amount=115.00,
            metadata={
                "Invoice Information": {
                    "number": "INV-123",
                    "date": "2025-01-01",
                    "total": "115.00",
                    "tax": "10.00",
                },
                "Vendor Information": {"name": "Test Vendor"},
                "Customer Information": {"name": "Test Customer"},
            },
        )

        result = await step.execute(invoice)

        recs = result.metadata["recommendations"]
        assert len(recs) == 1
        assert recs[0]["computed_total"] == 105.00
