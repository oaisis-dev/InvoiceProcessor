from __future__ import annotations

from unittest.mock import MagicMock

import pytest
from src.domain.enums import InvoiceStatus, Source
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


def _missing_field_messages(recs: list[dict[str, object]]) -> list[str]:
    """Extract messages from missing_field recommendations."""
    return [str(r["message"]) for r in recs if r["type"] == "missing_field"]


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
    async def test_should_run_false_when_non_invoice(self) -> None:
        """Validation is skipped entirely for non-invoice documents."""
        invoice_repo, line_item_repo = _make_repos()
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(is_non_invoice=True)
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
    async def test_missing_invoice_number_warns_not_fails(self) -> None:
        invoice_repo, line_item_repo = _make_repos()
        step = ValidateStep(invoice_repo, line_item_repo)
        metadata = {
            "Invoice Information": {"date": "2025-01-01", "total": "100"},
            "Vendor Information": {"name": "Vendor"},
        }
        invoice = _make_invoice(metadata=metadata)

        result = await step.execute(invoice)

        assert result.metadata["validated"] is True
        msgs = _missing_field_messages(result.metadata["recommendations"])
        assert any("number" in m for m in msgs)

    @pytest.mark.asyncio
    async def test_missing_vendor_name_warns_not_fails(self) -> None:
        invoice_repo, line_item_repo = _make_repos()
        step = ValidateStep(invoice_repo, line_item_repo)
        metadata = {
            "Invoice Information": {"number": "1", "date": "2025-01-01", "total": "100"},
            "Vendor Information": {},
        }
        invoice = _make_invoice(metadata=metadata)

        result = await step.execute(invoice)

        assert result.metadata["validated"] is True
        msgs = _missing_field_messages(result.metadata["recommendations"])
        assert any("vendor" in m.lower() for m in msgs)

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
    async def test_empty_line_items_warns_not_fails(self) -> None:
        invoice_repo, line_item_repo = _make_repos(line_items=[])
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice()

        result = await step.execute(invoice)

        assert result.metadata["validated"] is True
        msgs = _missing_field_messages(result.metadata["recommendations"])
        assert any("line items" in m.lower() for m in msgs)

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

    @pytest.mark.asyncio
    async def test_multiple_missing_fields_all_warned(self) -> None:
        """All missing fields appear as recommendations, not just the first."""
        invoice_repo, line_item_repo = _make_repos()
        step = ValidateStep(invoice_repo, line_item_repo)
        metadata: dict[str, object] = {
            "Invoice Information": {},
            "Vendor Information": {},
        }
        invoice = _make_invoice(metadata=metadata)

        result = await step.execute(invoice)

        assert result.metadata["validated"] is True
        msgs = _missing_field_messages(result.metadata["recommendations"])
        assert any("number" in m for m in msgs)
        assert any("date" in m for m in msgs)
        assert any("total" in m for m in msgs)
        assert any("vendor" in m.lower() for m in msgs)


class TestSoftRequiredDateField:
    """Date is soft-required: missing date flags a recommendation but does NOT halt."""

    @pytest.mark.asyncio
    async def test_missing_date_passes_validation_with_warning(self) -> None:
        invoice_repo, line_item_repo = _make_repos()
        step = ValidateStep(invoice_repo, line_item_repo)
        metadata = {
            "Invoice Information": {"number": "INV-123", "total": "100.00"},
            "Vendor Information": {"name": "Test Vendor"},
        }
        invoice = _make_invoice(metadata=metadata)

        result = await step.execute(invoice)

        assert result.metadata["validated"] is True
        recs = result.metadata["recommendations"]
        assert any(r["type"] == "missing_field" and "date" in r["message"] for r in recs)

    @pytest.mark.asyncio
    async def test_empty_date_flags_recommendation(self) -> None:
        invoice_repo, line_item_repo = _make_repos()
        step = ValidateStep(invoice_repo, line_item_repo)
        metadata = {
            "Invoice Information": {"number": "INV-123", "date": "", "total": "100.00"},
            "Vendor Information": {"name": "Test Vendor"},
        }
        invoice = _make_invoice(metadata=metadata)

        result = await step.execute(invoice)

        assert result.metadata["validated"] is True
        recs = result.metadata["recommendations"]
        assert any(r["type"] == "missing_field" for r in recs)

    @pytest.mark.asyncio
    async def test_present_date_no_missing_field_recommendation(self) -> None:
        items = [_make_line_item(description="Item A", extended_price=10.0)]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice()  # default has all fields

        result = await step.execute(invoice)

        assert result.metadata["validated"] is True
        recs = result.metadata["recommendations"]
        assert not any(r["type"] == "missing_field" for r in recs)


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
        mismatch = [r for r in recs if r["type"] == "total_mismatch"]
        assert len(mismatch) == 1
        assert mismatch[0]["expected_total"] == 100.00
        assert mismatch[0]["computed_total"] == 80.00
        assert mismatch[0]["difference"] == 20.00
        assert mismatch[0]["verification_required"] is True
        assert mismatch[0]["flagged_values"]["invoice_total"] == 100.00
        assert "may be inaccurate" in mismatch[0]["message"]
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
        # Only missing_field warnings possible, no total_mismatch
        assert not any(
            r["type"] == "total_mismatch" for r in result.metadata["recommendations"]
        )

    @pytest.mark.asyncio
    async def test_no_line_items_warns_and_skips_mismatch(self) -> None:
        invoice_repo, line_item_repo = _make_repos(line_items=[])
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(total_amount=100.00)

        result = await step.execute(invoice)

        recs = result.metadata["recommendations"]
        assert not any(r["type"] == "total_mismatch" for r in recs)
        assert any(
            r["type"] == "missing_field" and "line items" in r["message"].lower()
            for r in recs
        )
        assert result.metadata["validated"] is True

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
        assert not any(
            r["type"] == "total_mismatch" for r in result.metadata["recommendations"]
        )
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
        assert not any(
            r["type"] == "total_mismatch" for r in result.metadata["recommendations"]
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

        mismatch = [r for r in result.metadata["recommendations"] if r["type"] == "total_mismatch"]
        assert len(mismatch) == 1
        assert mismatch[0]["expected_total"] == 100.00
        assert mismatch[0]["computed_total"] == 80.00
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

        mismatch = [r for r in result.metadata["recommendations"] if r["type"] == "total_mismatch"]
        assert len(mismatch) == 1
        assert mismatch[0]["computed_total"] == 105.00

    @pytest.mark.asyncio
    async def test_twin_peaks_freight_resolves_mismatch(self) -> None:
        """Real scenario: Staples/Twin Peaks invoice where freight bridges the gap."""
        items = [
            _make_line_item(
                id="li-1", description="CLIPBOARDS",
                extended_price=19.18, tax_amount=2.24,
            ),
            _make_line_item(
                id="li-2", description="PUSH PINS",
                extended_price=6.09, tax_amount=0.50,
            ),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(
            total_amount=36.00,
            metadata={
                "Invoice Information": {
                    "number": "6022715491",
                    "date": "2025-01-29",
                    "total": "36.00",
                    "tax": "2.74",
                    "freight": "7.99",
                },
                "Vendor Information": {"name": "Staples"},
                "Customer Information": {"name": "Twin Peaks"},
            },
        )

        result = await step.execute(invoice)
        assert not any(
            r["type"] == "total_mismatch" for r in result.metadata["recommendations"]
        )
        invoice_repo.update_has_total_mismatch.assert_called_once_with("inv-001", False)

    @pytest.mark.asyncio
    async def test_shipping_resolves_mismatch(self) -> None:
        """Header-level shipping closes the gap between line items and total."""
        items = [
            _make_line_item(id="li-1", description="A", extended_price=90.00),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(
            total_amount=100.00,
            metadata={
                "Invoice Information": {
                    "number": "INV-200",
                    "date": "2025-02-01",
                    "total": "100.00",
                    "shipping": "10.00",
                },
                "Vendor Information": {"name": "Test Vendor"},
                "Customer Information": {"name": "Test Customer"},
            },
        )

        result = await step.execute(invoice)
        assert result.metadata["recommendations"] == []

    @pytest.mark.asyncio
    async def test_discount_subtracted_from_computed(self) -> None:
        """Discount reduces the computed total."""
        items = [
            _make_line_item(id="li-1", description="A", extended_price=100.00),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(
            total_amount=90.00,
            metadata={
                "Invoice Information": {
                    "number": "INV-300",
                    "date": "2025-02-01",
                    "total": "90.00",
                    "discount": "10.00",
                },
                "Vendor Information": {"name": "Test Vendor"},
                "Customer Information": {"name": "Test Customer"},
            },
        )

        result = await step.execute(invoice)
        assert result.metadata["recommendations"] == []

    @pytest.mark.asyncio
    async def test_combined_tax_freight_shipping_discount(self) -> None:
        """Full formula: line items + tax + freight + shipping - discount."""
        items = [
            _make_line_item(id="li-1", description="A", extended_price=200.00),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        # 200 + 15 (tax) + 10 (freight) + 5 (ship) - 20 (disc) = 210
        invoice = _make_invoice(
            total_amount=210.00,
            metadata={
                "Invoice Information": {
                    "number": "INV-400",
                    "date": "2025-02-01",
                    "total": "210.00",
                    "tax": "15.00",
                    "freight": "10.00",
                    "shipping": "5.00",
                    "discount": "20.00",
                },
                "Vendor Information": {"name": "Test Vendor"},
                "Customer Information": {"name": "Test Customer"},
            },
        )

        result = await step.execute(invoice)
        assert result.metadata["recommendations"] == []

    @pytest.mark.asyncio
    async def test_genuine_mismatch_still_flagged_with_extras(self) -> None:
        """Freight/tax don't fully explain the gap — mismatch is still reported."""
        items = [
            _make_line_item(id="li-1", description="A", extended_price=50.00),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(
            total_amount=100.00,
            metadata={
                "Invoice Information": {
                    "number": "INV-500",
                    "date": "2025-02-01",
                    "total": "100.00",
                    "tax": "5.00",
                    "freight": "3.00",
                },
                "Vendor Information": {"name": "Test Vendor"},
                "Customer Information": {"name": "Test Customer"},
            },
        )

        result = await step.execute(invoice)
        mismatch = [r for r in result.metadata["recommendations"] if r["type"] == "total_mismatch"]
        assert len(mismatch) == 1
        assert mismatch[0]["computed_total"] == 58.00
        assert mismatch[0]["expected_total"] == 100.00
        assert "Freight: $3.00" in mismatch[0]["message"]

    @pytest.mark.asyncio
    async def test_penny_tolerance(self) -> None:
        """Differences <= $0.01 are ignored (rounding tolerance)."""
        items = [
            _make_line_item(id="li-1", description="A", extended_price=99.996),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(total_amount=100.00)

        result = await step.execute(invoice)
        assert not any(
            r["type"] == "total_mismatch" for r in result.metadata["recommendations"]
        )


class TestPriceShiftDetection:
    """Tests for unpriced-item and price-row shift detection."""

    @pytest.mark.asyncio
    async def test_unpriced_item_with_mismatch_flags_price_shift(self) -> None:
        """Reproduces the ONION ICELESS scenario: unpriced item + total mismatch."""
        items = [
            _make_line_item(
                id="li-1", sort_order=1,
                description="ASPARAGUS", extended_price=36.27,
            ),
            _make_line_item(
                id="li-2", sort_order=2,
                description="ONION ICELESS 4/2# CTN",
                unit_price=None, extended_price=None,
            ),
            _make_line_item(
                id="li-3", sort_order=3,
                description="ORANGE 88 COUNT", extended_price=6.33,
            ),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(total_amount=60.00)

        result = await step.execute(invoice)

        recs = result.metadata["recommendations"]
        shift = [r for r in recs if r["type"] == "price_shift"]
        assert len(shift) == 1
        assert "ONION ICELESS" in shift[0]["message"]
        assert shift[0]["unpriced_sort_orders"] == [2]
        assert "misalignment" in shift[0]["message"].lower()

    @pytest.mark.asyncio
    async def test_unpriced_item_without_mismatch_flags_unpriced_only(self) -> None:
        """Unpriced item but total matches → just flag the unpriced item, no shift."""
        items = [
            _make_line_item(
                id="li-1", sort_order=1,
                description="Widget A", extended_price=50.00,
            ),
            _make_line_item(
                id="li-2", sort_order=2,
                description="Free Sample",
                unit_price=None, extended_price=None,
            ),
            _make_line_item(
                id="li-3", sort_order=3,
                description="Widget B", extended_price=50.00,
            ),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(total_amount=100.00)

        result = await step.execute(invoice)

        recs = result.metadata["recommendations"]
        assert not any(r["type"] == "price_shift" for r in recs)
        unpriced = [r for r in recs if r["type"] == "unpriced_item"]
        assert len(unpriced) == 1
        assert unpriced[0]["sort_order"] == 2
        assert "Free Sample" in unpriced[0]["message"]

    @pytest.mark.asyncio
    async def test_multiple_unpriced_items_with_mismatch(self) -> None:
        """Multiple unpriced items all listed in the price_shift recommendation."""
        items = [
            _make_line_item(
                id="li-1", sort_order=1,
                description="Item A", unit_price=None, extended_price=None,
            ),
            _make_line_item(
                id="li-2", sort_order=2,
                description="Item B", extended_price=30.00,
            ),
            _make_line_item(
                id="li-3", sort_order=3,
                description="Item C", unit_price=None, extended_price=None,
            ),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(total_amount=100.00)

        result = await step.execute(invoice)

        shift = [r for r in result.metadata["recommendations"] if r["type"] == "price_shift"]
        assert len(shift) == 1
        assert shift[0]["unpriced_sort_orders"] == [1, 3]
        assert "2 line item(s)" in shift[0]["message"]

    @pytest.mark.asyncio
    async def test_all_items_priced_no_shift_flag(self) -> None:
        """All items have prices — no unpriced or shift recommendations."""
        items = [
            _make_line_item(
                id="li-1", sort_order=1,
                description="A", extended_price=50.00,
            ),
            _make_line_item(
                id="li-2", sort_order=2,
                description="B", extended_price=30.00,
            ),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(total_amount=100.00)

        result = await step.execute(invoice)

        recs = result.metadata["recommendations"]
        assert not any(r["type"] in ("price_shift", "unpriced_item") for r in recs)

    @pytest.mark.asyncio
    async def test_item_with_unit_price_only_not_flagged(self) -> None:
        """Item with unit_price but no extended_price is NOT unpriced."""
        items = [
            _make_line_item(
                id="li-1", sort_order=1,
                description="Widget", quantity=2, unit_price=10.00,
                extended_price=None,
            ),
        ]
        invoice_repo, line_item_repo = _make_repos(line_items=items)
        step = ValidateStep(invoice_repo, line_item_repo)
        invoice = _make_invoice(total_amount=100.00)

        result = await step.execute(invoice)

        recs = result.metadata["recommendations"]
        assert not any(r["type"] in ("price_shift", "unpriced_item") for r in recs)
