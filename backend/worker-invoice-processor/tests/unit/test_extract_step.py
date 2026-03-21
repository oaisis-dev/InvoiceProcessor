from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import pytest
from src.domain.enums import InvoiceStatus, Source
from src.domain.exceptions import ExtractionError
from src.domain.models import InvoiceRecord
from src.pipeline.steps.extract import (
    ExtractStep,
    _cross_check_pricing,
    _normalise_line_item,
    _normalize_date,
)
from src.ports.llm import ExtractionResult
from src.utils.currency import parse_amount


def _make_invoice(**overrides: object) -> InvoiceRecord:
    defaults = {
        "id": "inv-001",
        "org_id": "org-001",
        "status": InvoiceStatus.processing,
        "source": Source.web_upload,
        "original_filename": "test.pdf",
        "stored_path": "invoices/inv-001/test.pdf",
        "raw_text": "INVOICE #123\nTotal: $100.00",
    }
    defaults.update(overrides)
    return InvoiceRecord(**defaults)  # type: ignore[arg-type]


def _make_extraction_result(**overrides: object) -> ExtractionResult:
    defaults = {
        "invoice_info": {"number": "INV-123", "date": "2025-01-01", "total": "1,250.00"},
        "vendor_info": {"name": "Acme Corp"},
        "customer_info": {"name": "Test Customer"},
        "line_items": [
            {"description": "Widget", "extended_price": "50.00"},
            {"description": "Gadget", "extended_price": "75.00"},
        ],
        "raw_response": '{"Invoice Information": {}}',
    }
    defaults.update(overrides)
    return ExtractionResult(**defaults)  # type: ignore[arg-type]


def _make_deps(
    extraction_result: ExtractionResult | None = None,
) -> tuple[AsyncMock, MagicMock, MagicMock]:
    extractor = AsyncMock()
    extractor.extract_invoice_data.return_value = extraction_result or _make_extraction_result()
    invoice_repo = MagicMock()
    line_item_repo = MagicMock()
    return extractor, invoice_repo, line_item_repo


class TestExtractStep:
    @pytest.mark.asyncio
    async def test_should_run_true_when_no_extraction(self) -> None:
        extractor, invoice_repo, line_item_repo = _make_deps()
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()
        assert await step.should_run(invoice) is True

    @pytest.mark.asyncio
    async def test_should_run_false_when_already_extracted(self) -> None:
        extractor, invoice_repo, line_item_repo = _make_deps()
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice(metadata={"Invoice Information": {"number": "1"}})
        assert await step.should_run(invoice) is False

    @pytest.mark.asyncio
    async def test_raises_extraction_error_without_raw_text(self) -> None:
        extractor, invoice_repo, line_item_repo = _make_deps()
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice(raw_text=None)

        with pytest.raises(ExtractionError, match="No raw text"):
            await step.execute(invoice)

    @pytest.mark.asyncio
    async def test_stores_extraction_results_in_db(self) -> None:
        extractor, invoice_repo, line_item_repo = _make_deps()
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()

        await step.execute(invoice)

        call_kwargs = invoice_repo.store_extraction_results.call_args[1]
        assert call_kwargs["invoice_id"] == "inv-001"
        assert call_kwargs["vendor_name"] == "Acme Corp"
        assert call_kwargs["invoice_number"] == "INV-123"
        assert call_kwargs["invoice_date"] == "2025-01-01"
        assert call_kwargs["total_amount"] == 1250.00
        stored_meta = call_kwargs["metadata"]
        assert stored_meta["Invoice Information"] == {
            "number": "INV-123",
            "date": "2025-01-01",
            "total": "1,250.00",
        }
        assert stored_meta["Vendor Information"] == {"name": "Acme Corp"}
        assert stored_meta["Customer Information"] == {"name": "Test Customer"}
        assert stored_meta["document_type"] == "invoice"
        assert stored_meta["is_invoice_confidence"] == 1.0
        assert stored_meta["detected_currency"] is None

    @pytest.mark.asyncio
    async def test_persists_line_items_with_sort_order(self) -> None:
        extractor, invoice_repo, line_item_repo = _make_deps()
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()

        await step.execute(invoice)

        line_item_repo.bulk_upsert.assert_called_once()
        args = line_item_repo.bulk_upsert.call_args
        items = args[0][1]
        assert items[0]["sort_order"] == 1
        assert items[1]["sort_order"] == 2

    @pytest.mark.asyncio
    async def test_stores_document_type_in_metadata(self) -> None:
        """document_type and is_invoice_confidence are persisted in metadata."""
        result = _make_extraction_result(
            document_type="packing_slip",
            is_invoice_confidence=0.1,
        )
        extractor, invoice_repo, line_item_repo = _make_deps(result)
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()

        updated = await step.execute(invoice)

        assert updated.metadata["document_type"] == "packing_slip"
        assert updated.metadata["is_invoice_confidence"] == 0.1
        # Verify it was also sent to DB via store_extraction_results
        call_kwargs = invoice_repo.store_extraction_results.call_args
        stored_metadata = call_kwargs[1]["metadata"] if call_kwargs[1] else call_kwargs[0][1]
        assert stored_metadata["document_type"] == "packing_slip"
        assert stored_metadata["is_invoice_confidence"] == 0.1

    @pytest.mark.asyncio
    async def test_parses_total_with_commas(self) -> None:
        result = _make_extraction_result(
            invoice_info={"number": "1", "date": "2025-01-01", "total": "12,345.67"},
        )
        extractor, invoice_repo, line_item_repo = _make_deps(result)
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()

        updated = await step.execute(invoice)
        assert updated.total_amount == 12345.67

    @pytest.mark.asyncio
    async def test_parses_total_with_dollar_sign(self) -> None:
        result = _make_extraction_result(
            invoice_info={"number": "1", "date": "2025-01-01", "total": "$36.00"},
        )
        extractor, invoice_repo, line_item_repo = _make_deps(result)
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()

        updated = await step.execute(invoice)
        assert updated.total_amount == 36.00

    @pytest.mark.asyncio
    async def test_handles_unparseable_total(self) -> None:
        result = _make_extraction_result(
            invoice_info={"number": "1", "date": "2025-01-01", "total": "N/A"},
        )
        extractor, invoice_repo, line_item_repo = _make_deps(result)
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()

        updated = await step.execute(invoice)
        assert updated.total_amount is None

    @pytest.mark.asyncio
    async def test_skips_line_item_upsert_when_empty(self) -> None:
        result = _make_extraction_result(line_items=[])
        extractor, invoice_repo, line_item_repo = _make_deps(result)
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()

        await step.execute(invoice)
        line_item_repo.bulk_upsert.assert_not_called()

    @pytest.mark.asyncio
    async def test_drops_line_items_with_blank_description(self) -> None:
        """Gemini sometimes emits a phantom first item with no description."""
        result = _make_extraction_result(
            line_items=[
                {"unit_price": 17.87},  # phantom — no description
                {"description": "BUTTERMILK BLEND BKNG", "unit_price": 17.87},
                {"description": "LOL CHEESE AMER W/JAL", "unit_price": 79.18},
            ],
        )
        extractor, invoice_repo, line_item_repo = _make_deps(result)
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()

        await step.execute(invoice)

        line_item_repo.bulk_upsert.assert_called_once()
        items = line_item_repo.bulk_upsert.call_args[0][1]
        assert len(items) == 2
        assert items[0]["description"] == "BUTTERMILK BLEND BKNG"
        assert items[0]["sort_order"] == 1
        assert items[1]["description"] == "LOL CHEESE AMER W/JAL"
        assert items[1]["sort_order"] == 2

    @pytest.mark.asyncio
    async def test_skips_upsert_when_all_items_lack_description(self) -> None:
        result = _make_extraction_result(
            line_items=[
                {"unit_price": 10.00},
                {"description": "", "unit_price": 20.00},
                {"description": "   ", "unit_price": 30.00},
            ],
        )
        extractor, invoice_repo, line_item_repo = _make_deps(result)
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()

        await step.execute(invoice)
        line_item_repo.bulk_upsert.assert_not_called()

    @pytest.mark.asyncio
    async def test_updates_in_memory_record(self) -> None:
        extractor, invoice_repo, line_item_repo = _make_deps()
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()

        updated = await step.execute(invoice)
        assert updated.vendor_name == "Acme Corp"
        assert updated.invoice_number == "INV-123"
        assert "Invoice Information" in updated.metadata

    @pytest.mark.asyncio
    async def test_passes_page_texts_to_extractor(self) -> None:
        extractor, invoice_repo, line_item_repo = _make_deps()
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice(page_texts=["page 1 text", "page 2 text"])

        await step.execute(invoice)

        extractor.extract_invoice_data.assert_called_once_with(
            invoice.raw_text,
            page_texts=["page 1 text", "page 2 text"],
        )

    @pytest.mark.asyncio
    async def test_passes_none_page_texts_when_empty(self) -> None:
        extractor, invoice_repo, line_item_repo = _make_deps()
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()  # page_texts defaults to empty list

        await step.execute(invoice)

        extractor.extract_invoice_data.assert_called_once_with(
            invoice.raw_text,
            page_texts=None,
        )


class TestNormaliseLineItem:
    """Tests for _normalise_line_item alias mapping and type coercion."""

    def test_maps_qty_to_quantity(self) -> None:
        raw = {"qty": 5, "description": "Chicken Wings"}
        result = _normalise_line_item(raw)
        assert result["quantity"] == 5
        assert "qty" not in result

    def test_maps_code_to_item_code(self) -> None:
        raw = {"code": "A001", "description": "Widget"}
        result = _normalise_line_item(raw)
        assert result["item_code"] == "A001"
        assert "code" not in result

    def test_maps_product_code_to_item_code(self) -> None:
        raw = {"product_code": "B002", "description": "Gadget"}
        result = _normalise_line_item(raw)
        assert result["item_code"] == "B002"

    def test_maps_price_to_unit_price(self) -> None:
        raw = {"price": 12.50, "description": "Widget"}
        result = _normalise_line_item(raw)
        assert result["unit_price"] == 12.50

    def test_coerces_string_quantity_to_float(self) -> None:
        raw = {"quantity": "3"}
        result = _normalise_line_item(raw)
        assert result["quantity"] == 3.0

    def test_coerces_quantity_with_x_suffix(self) -> None:
        raw = {"quantity": "2x"}
        result = _normalise_line_item(raw)
        assert result["quantity"] == 2.0

    def test_coerces_quantity_with_commas(self) -> None:
        raw = {"quantity": "1,000"}
        result = _normalise_line_item(raw)
        assert result["quantity"] == 1000.0

    def test_unparseable_quantity_becomes_none(self) -> None:
        raw = {"quantity": "N/A"}
        result = _normalise_line_item(raw)
        assert result["quantity"] is None

    def test_numeric_quantity_passes_through(self) -> None:
        raw = {"quantity": 7.5}
        result = _normalise_line_item(raw)
        assert result["quantity"] == 7.5

    def test_none_quantity_stays_none(self) -> None:
        raw = {"quantity": None}
        result = _normalise_line_item(raw)
        assert result["quantity"] is None

    def test_canonical_keys_pass_through_unchanged(self) -> None:
        raw = {"quantity": 2, "item_code": "X1", "description": "Test"}
        result = _normalise_line_item(raw)
        assert result == raw

    def test_coerces_string_tax_amount_to_float(self) -> None:
        raw = {"description": "Service", "tax_amount": "6.73"}
        result = _normalise_line_item(raw)
        assert result["tax_amount"] == 6.73

    def test_coerces_tax_amount_with_dollar_sign(self) -> None:
        raw = {"description": "Service", "tax_amount": "$10.31"}
        result = _normalise_line_item(raw)
        assert result["tax_amount"] == 10.31

    def test_coerces_tax_amount_with_commas(self) -> None:
        raw = {"description": "Service", "tax_amount": "1,234.56"}
        result = _normalise_line_item(raw)
        assert result["tax_amount"] == 1234.56

    def test_unparseable_tax_amount_becomes_none(self) -> None:
        raw = {"description": "Service", "tax_amount": "N/A"}
        result = _normalise_line_item(raw)
        assert result["tax_amount"] is None

    def test_numeric_tax_amount_passes_through(self) -> None:
        raw = {"description": "Service", "tax_amount": 4.13}
        result = _normalise_line_item(raw)
        assert result["tax_amount"] == 4.13

    def test_none_tax_amount_stays_none(self) -> None:
        raw = {"description": "Service", "tax_amount": None}
        result = _normalise_line_item(raw)
        assert result["tax_amount"] is None


class TestNormalizeDate:
    """Tests for _normalize_date() multi-format date parsing."""

    # -- European formats (DD.MM.YYYY, DD/MM/YYYY, DD-MM-YYYY) --

    def test_german_dot_format(self) -> None:
        assert _normalize_date("05.02.2025") == "2025-02-05"

    def test_european_slash_format(self) -> None:
        assert _normalize_date("31/01/2025") == "2025-01-31"

    def test_european_dash_format(self) -> None:
        assert _normalize_date("15-06-2025") == "2025-06-15"

    # -- Named-month formats --

    def test_spaced_abbreviated_month(self) -> None:
        assert _normalize_date("05 - Feb - 2025") == "2025-02-05"

    def test_dash_abbreviated_month(self) -> None:
        assert _normalize_date("05-Feb-2025") == "2025-02-05"

    def test_space_abbreviated_month(self) -> None:
        assert _normalize_date("05 Feb 2025") == "2025-02-05"

    def test_us_abbreviated_month(self) -> None:
        assert _normalize_date("Feb 05, 2025") == "2025-02-05"

    def test_full_month_name(self) -> None:
        assert _normalize_date("February 05, 2025") == "2025-02-05"

    # -- ISO format --

    def test_iso_format(self) -> None:
        assert _normalize_date("2025-02-05") == "2025-02-05"

    # -- US numeric formats --

    def test_us_slash_format(self) -> None:
        # Day <= 12 is ambiguous; EU tried first, so 02/05/2025 → Feb 5
        assert _normalize_date("02/05/2025") == "2025-05-02"

    def test_us_dash_format(self) -> None:
        assert _normalize_date("02-05-2025") == "2025-05-02"

    # -- Edge cases --

    def test_none_returns_none(self) -> None:
        assert _normalize_date(None) is None

    def test_empty_string_returns_none(self) -> None:
        assert _normalize_date("") is None

    def test_whitespace_only_returns_none(self) -> None:
        assert _normalize_date("   ") is None

    def test_unparseable_returns_none(self) -> None:
        assert _normalize_date("not-a-date") is None

    def test_partial_date_returns_none(self) -> None:
        assert _normalize_date("2025-13-01") is None

    def test_strips_whitespace(self) -> None:
        assert _normalize_date("  05.02.2025  ") == "2025-02-05"


class TestParseAmount:
    """Tests for parse_amount (currency utility, used by extract step)."""

    def test_none_returns_none(self) -> None:
        assert parse_amount(None) is None

    def test_float_passes_through(self) -> None:
        assert parse_amount(28.40) == 28.40

    def test_int_becomes_float(self) -> None:
        assert parse_amount(28) == 28.0

    def test_string_number(self) -> None:
        assert parse_amount("28.40") == 28.40

    def test_dollar_sign_stripped(self) -> None:
        assert parse_amount("$28.40") == 28.40

    def test_commas_stripped(self) -> None:
        assert parse_amount("1,234.56") == 1234.56

    def test_unparseable_returns_none(self) -> None:
        assert parse_amount("N/A") is None


class TestPoundSignUnitMigration:
    """Tests for pound-sign unit→size migration in _normalise_line_item."""

    def test_pound_sign_with_space_moves_to_size(self) -> None:
        raw = {"description": "Pepper", "unit": "10 #", "quantity": 2}
        result = _normalise_line_item(raw)
        assert result["size"] == "10 #"
        assert result["unit"] == "LB"

    def test_pound_sign_no_space(self) -> None:
        raw = {"description": "Onion", "unit": "2#"}
        result = _normalise_line_item(raw)
        assert result["size"] == "2#"
        assert result["unit"] == "LB"

    def test_preserves_existing_size(self) -> None:
        """If size already set, don't overwrite — but still fix unit."""
        raw = {"description": "Fish", "unit": "5 #", "size": "FILLET"}
        result = _normalise_line_item(raw)
        assert result["size"] == "FILLET"
        assert result["unit"] == "LB"

    def test_numeric_lb_suffix(self) -> None:
        raw = {"description": "Pork", "unit": "10LB"}
        result = _normalise_line_item(raw)
        assert result["size"] == "10LB"
        assert result["unit"] == "LB"

    def test_decimal_pound_sign(self) -> None:
        raw = {"description": "Cheese", "unit": "2.5 #"}
        result = _normalise_line_item(raw)
        assert result["size"] == "2.5 #"
        assert result["unit"] == "LB"

    def test_standard_unit_not_modified(self) -> None:
        raw = {"description": "Napkins", "unit": "CS"}
        result = _normalise_line_item(raw)
        assert result["unit"] == "CS"
        assert result.get("size") is None

    def test_case_unit_not_modified(self) -> None:
        raw = {"description": "Rice", "unit": "CASE"}
        result = _normalise_line_item(raw)
        assert result["unit"] == "CASE"

    def test_plain_lb_not_matched(self) -> None:
        """Plain 'LB' without a leading number is not a weight descriptor."""
        raw = {"description": "Steak", "unit": "LB"}
        result = _normalise_line_item(raw)
        assert result["unit"] == "LB"
        assert result.get("size") is None


class TestCrossCheckPricing:
    """Tests for _cross_check_pricing mathematical validation."""

    def test_computes_extended_when_missing(self) -> None:
        item = {"quantity": 3, "unit_price": 10.00}
        result = _cross_check_pricing(item)
        assert result["extended_price"] == 30.00

    def test_computes_unit_price_when_missing(self) -> None:
        item = {"quantity": 2, "extended_price": 28.40}
        result = _cross_check_pricing(item)
        assert result["unit_price"] == 14.20

    def test_fixes_unit_price_when_swapped_with_extended(self) -> None:
        """LLM copied extended_price into unit_price — the most common error."""
        item = {"quantity": 2, "unit_price": 28.40, "extended_price": 28.40}
        result = _cross_check_pricing(item)
        assert result["unit_price"] == 14.20
        assert result["extended_price"] == 28.40

    def test_adjusts_unit_price_for_wrong_qty(self) -> None:
        """qty=1 but ep=35.14 and up=17.57 → up corrected to 35.14."""
        item = {"quantity": 1, "unit_price": 17.57, "extended_price": 35.14}
        result = _cross_check_pricing(item)
        assert result["unit_price"] == 35.14
        assert result["extended_price"] == 35.14

    def test_consistent_prices_unchanged(self) -> None:
        item = {"quantity": 3, "unit_price": 10.00, "extended_price": 30.00}
        result = _cross_check_pricing(item)
        assert result["unit_price"] == 10.00
        assert result["extended_price"] == 30.00

    def test_tolerance_within_one_cent(self) -> None:
        """Rounding within $0.01 is considered consistent."""
        item = {"quantity": 3, "unit_price": 10.003, "extended_price": 30.01}
        result = _cross_check_pricing(item)
        assert result["unit_price"] == 10.003  # unchanged

    def test_no_prices_unchanged(self) -> None:
        item = {"description": "Free sample"}
        result = _cross_check_pricing(item)
        assert "unit_price" not in result
        assert "extended_price" not in result

    def test_zero_quantity_no_division(self) -> None:
        item = {"quantity": 0, "unit_price": None, "extended_price": 50.00}
        result = _cross_check_pricing(item)
        assert result["unit_price"] is None

    def test_fractional_quantity(self) -> None:
        item = {"quantity": 2.5, "unit_price": 12.00}
        result = _cross_check_pricing(item)
        assert result["extended_price"] == 30.00

    def test_only_extended_price_present(self) -> None:
        """Only ep, no qty or up — nothing to infer."""
        item = {"extended_price": 50.00}
        result = _cross_check_pricing(item)
        assert result.get("unit_price") is None
        assert result["extended_price"] == 50.00


class TestExtractionConfidenceCrossValidation:
    """Tests for cross-validation between line item sum and header total.

    Thresholds (updated):
    - "low":  discrepancy > $5.00 OR > 5% of total
    - "medium": discrepancy > $1.00
    - "high": discrepancy <= $1.00
    """

    @pytest.mark.asyncio
    async def test_high_confidence_when_sum_matches_total(self) -> None:
        """Items sum matches total within $1.00 -> extraction_confidence = 'high'."""
        result = _make_extraction_result(
            invoice_info={"number": "1", "date": "2025-01-01", "total": "$125.00"},
            line_items=[
                {"description": "Widget A", "extended_price": 50.00},
                {"description": "Widget B", "extended_price": 75.00},
            ],
        )
        extractor, invoice_repo, line_item_repo = _make_deps(result)
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()

        updated = await step.execute(invoice)

        assert updated.metadata["extraction_confidence"] == "high"
        assert "extraction_warnings" not in updated.metadata
        invoice_repo.update_metadata.assert_called_once()
        call_args = invoice_repo.update_metadata.call_args[0]
        assert call_args[1]["extraction_confidence"] == "high"

    @pytest.mark.asyncio
    async def test_low_confidence_when_sum_diverges_large_amount(self) -> None:
        """Items sum diverges >$5 and >5% from total -> 'low' + warning."""
        result = _make_extraction_result(
            invoice_info={"number": "1", "date": "2025-01-01", "total": "$1000.00"},
            line_items=[
                {"description": "Widget A", "extended_price": 400.00},
                {"description": "Widget B", "extended_price": 100.00},
            ],
        )
        extractor, invoice_repo, line_item_repo = _make_deps(result)
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()

        updated = await step.execute(invoice)

        assert updated.metadata["extraction_confidence"] == "low"
        assert len(updated.metadata["extraction_warnings"]) == 1
        warning = updated.metadata["extraction_warnings"][0]
        assert "$500.00" in warning
        assert "$1,000.00" in warning
        assert "please verify against" in warning

    @pytest.mark.asyncio
    async def test_low_confidence_when_absolute_discrepancy_over_5_dollars(self) -> None:
        """Discrepancy > $5 triggers 'low' even when < 5% of total."""
        # total = 5000, items sum = 4990 => discrepancy = $10, pct = 0.2%
        result = _make_extraction_result(
            invoice_info={"number": "1", "date": "2025-01-01", "total": "$5000.00"},
            line_items=[
                {"description": "Widget A", "extended_price": 2500.00},
                {"description": "Widget B", "extended_price": 2490.00},
            ],
        )
        extractor, invoice_repo, line_item_repo = _make_deps(result)
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()

        updated = await step.execute(invoice)

        assert updated.metadata["extraction_confidence"] == "low"
        assert len(updated.metadata["extraction_warnings"]) >= 1

    @pytest.mark.asyncio
    async def test_low_confidence_when_pct_over_5_percent(self) -> None:
        """Discrepancy > 5% triggers 'low' even when < $5 absolute."""
        # total = 50, items sum = 45 => discrepancy = $5 (10%)
        result = _make_extraction_result(
            invoice_info={"number": "1", "date": "2025-01-01", "total": "$50.00"},
            line_items=[
                {"description": "Widget A", "extended_price": 25.00},
                {"description": "Widget B", "extended_price": 20.00},
            ],
        )
        extractor, invoice_repo, line_item_repo = _make_deps(result)
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()

        updated = await step.execute(invoice)

        assert updated.metadata["extraction_confidence"] == "low"

    @pytest.mark.asyncio
    async def test_medium_confidence_when_small_discrepancy(self) -> None:
        """Discrepancy between $1 and $5 (and <5%) -> 'medium' + warning."""
        # total = 100, items sum = 97 => discrepancy = $3, 3% < 5%
        result = _make_extraction_result(
            invoice_info={"number": "1", "date": "2025-01-01", "total": "$100.00"},
            line_items=[
                {"description": "Widget A", "extended_price": 50.00},
                {"description": "Widget B", "extended_price": 47.00},
            ],
        )
        extractor, invoice_repo, line_item_repo = _make_deps(result)
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()

        updated = await step.execute(invoice)

        assert updated.metadata["extraction_confidence"] == "medium"
        assert len(updated.metadata["extraction_warnings"]) == 1
        assert "please review for accuracy" in updated.metadata["extraction_warnings"][0]

    @pytest.mark.asyncio
    async def test_no_confidence_when_total_is_none(self) -> None:
        """No total -> no extraction_confidence key in metadata."""
        result = _make_extraction_result(
            invoice_info={"number": "1", "date": "2025-01-01"},
            line_items=[
                {"description": "Widget A", "extended_price": 50.00},
            ],
        )
        extractor, invoice_repo, line_item_repo = _make_deps(result)
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()

        updated = await step.execute(invoice)

        assert "extraction_confidence" not in updated.metadata
        invoice_repo.update_metadata.assert_not_called()

    @pytest.mark.asyncio
    async def test_cross_validation_includes_tax_amounts(self) -> None:
        """Tax-inclusive check: sum(extended_price + tax) vs total gives better match."""
        # items sum = 90, tax sum = 10 => tax-inclusive = 100 matches total exactly
        result = _make_extraction_result(
            invoice_info={"number": "1", "date": "2025-01-01", "total": "$100.00"},
            line_items=[
                {"description": "Widget A", "extended_price": 50.00, "tax_amount": 5.00},
                {"description": "Widget B", "extended_price": 40.00, "tax_amount": 5.00},
            ],
        )
        extractor, invoice_repo, line_item_repo = _make_deps(result)
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()

        updated = await step.execute(invoice)

        # Without tax: discrepancy = $10 > $5 → would be "low"
        # With tax: discrepancy = $0 → "high"
        assert updated.metadata["extraction_confidence"] == "high"

    @pytest.mark.asyncio
    async def test_ocr_confidence_warning_when_page_below_threshold(self) -> None:
        """Low OCR confidence on a page adds warning and downgrades confidence."""
        result = _make_extraction_result(
            invoice_info={"number": "1", "date": "2025-01-01", "total": "$125.00"},
            line_items=[
                {"description": "Widget A", "extended_price": 50.00},
                {"description": "Widget B", "extended_price": 75.00},
            ],
        )
        extractor, invoice_repo, line_item_repo = _make_deps(result)
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice(
            page_confidences=[0.95, 0.92, 0.60],
            confidence_scores={"ocr": 0.82},
        )

        updated = await step.execute(invoice)

        # Would be "high" from cross-validation, but OCR check downgrades to "medium"
        assert updated.metadata["extraction_confidence"] == "medium"
        warnings = updated.metadata.get("extraction_warnings", [])
        assert any("Low OCR confidence" in w for w in warnings)
        assert any("page 3" in w for w in warnings)

    @pytest.mark.asyncio
    async def test_ocr_confidence_no_warning_when_all_pages_above_threshold(self) -> None:
        """No OCR warning when all pages have confidence >= 80%."""
        result = _make_extraction_result(
            invoice_info={"number": "1", "date": "2025-01-01", "total": "$125.00"},
            line_items=[
                {"description": "Widget A", "extended_price": 50.00},
                {"description": "Widget B", "extended_price": 75.00},
            ],
        )
        extractor, invoice_repo, line_item_repo = _make_deps(result)
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice(
            page_confidences=[0.95, 0.92, 0.88],
            confidence_scores={"ocr": 0.92},
        )

        updated = await step.execute(invoice)

        assert updated.metadata["extraction_confidence"] == "high"
        assert "extraction_warnings" not in updated.metadata

    @pytest.mark.asyncio
    async def test_populates_per_field_confidence_from_ocr(self) -> None:
        """Per-field confidence scores populated from OCR confidence."""
        result = _make_extraction_result(
            invoice_info={"number": "1", "date": "2025-01-01", "total": "$125.00"},
            line_items=[
                {"description": "Widget A", "extended_price": 50.00},
                {"description": "Widget B", "extended_price": 75.00},
            ],
        )
        extractor, invoice_repo, line_item_repo = _make_deps(result)
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice(confidence_scores={"ocr": 0.93})

        updated = await step.execute(invoice)

        cs = updated.confidence_scores
        assert cs is not None
        assert cs["vendor_name"] == 0.93
        assert cs["invoice_number"] == 0.93
        assert cs["invoice_date"] == 0.93
        assert cs["total_amount"] == 0.93


class TestNormalisationIntegration:
    """End-to-end tests through _normalise_line_item combining all fixes."""

    def test_string_prices_coerced_then_cross_checked(self) -> None:
        raw = {
            "description": "Item",
            "quantity": 2,
            "unit_price": "$14.20",
            "extended_price": "28.40",
        }
        result = _normalise_line_item(raw)
        assert result["unit_price"] == 14.20
        assert result["extended_price"] == 28.40

    def test_pound_unit_and_pricing_fix_combined(self) -> None:
        """Reproduces the PEPPER JALAPENO scenario from invoice 893917."""
        raw = {
            "description": "PEPPER JALAPENO 38 # CTN",
            "quantity": 2,
            "unit": "10 #",
            "unit_price": 28.40,
            "extended_price": 28.40,
        }
        result = _normalise_line_item(raw)
        assert result["size"] == "10 #"
        assert result["unit"] == "LB"
        assert result["unit_price"] == 14.20
        assert result["extended_price"] == 28.40

    @pytest.mark.asyncio
    async def test_pricing_fix_flows_through_execute(self) -> None:
        """Cross-check pricing runs through the full ExtractStep.execute path."""
        result = _make_extraction_result(
            line_items=[
                {
                    "description": "Cream Cheese",
                    "quantity": 2,
                    "unit_price": 28.40,
                    "extended_price": 28.40,
                },
            ],
        )
        extractor, invoice_repo, line_item_repo = _make_deps(result)
        step = ExtractStep(extractor, invoice_repo, line_item_repo)
        invoice = _make_invoice()

        await step.execute(invoice)

        items = line_item_repo.bulk_upsert.call_args[0][1]
        assert items[0]["unit_price"] == 14.20
        assert items[0]["extended_price"] == 28.40
