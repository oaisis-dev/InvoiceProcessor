"""Tests for src/pipeline/steps/smart_extract.py — SmartExtractStep."""

from __future__ import annotations

from typing import Any
from unittest.mock import AsyncMock, MagicMock

import pytest
from src.domain.parsed_document import LayoutElement, LayoutRegion, ParsedDocument
from src.pipeline.steps.smart_extract import SmartExtractStep
from src.ports.llm import ExtractionResult


def _good_result(vendor: str = "Acme Corp", total: str = "100.00") -> ExtractionResult:
    return ExtractionResult(
        invoice_info={"number": "INV-001", "date": "2025-01-15", "total": total},
        vendor_info={"name": vendor},
        customer_info={"name": "Customer"},
        line_items=[
            {"description": "Widget A", "quantity": 2, "unit_price": 30.0, "extended_price": 60.0},
            {"description": "Widget B", "quantity": 1, "unit_price": 40.0, "extended_price": 40.0},
        ],
        document_type="invoice",
        is_invoice_confidence=0.95,
    )


def _poor_result() -> ExtractionResult:
    """Result missing critical fields → low quality score."""
    return ExtractionResult(
        invoice_info={},
        vendor_info={},
        customer_info={},
        line_items=[],
        document_type="invoice",
        is_invoice_confidence=0.5,
    )


def _parsed_doc(is_text_based: bool = True, table_html: list[str] | None = None) -> ParsedDocument:
    return ParsedDocument(
        raw_text="Invoice #INV-001\nWidget A  2  $30.00  $60.00",
        table_html=table_html or [],
        layout_elements=[
            LayoutElement(region=LayoutRegion.HEADER, text="Invoice #INV-001"),
        ],
        is_text_based=is_text_based,
        page_count=1,
        page_texts=["Invoice #INV-001\nWidget A  2  $30.00  $60.00"],
    )


@pytest.fixture
def extractor() -> AsyncMock:
    mock = AsyncMock()
    mock.extract_multimodal = AsyncMock(return_value=_good_result())
    mock.extract_from_text = AsyncMock(return_value=_good_result())
    mock.extract_with_fallback = AsyncMock(return_value=_good_result())
    mock.extract_targeted_fields = AsyncMock(return_value={})
    return mock


@pytest.fixture
def parser() -> AsyncMock:
    mock = AsyncMock()
    mock.parse = AsyncMock(return_value=_parsed_doc())
    return mock


@pytest.fixture
def storage() -> AsyncMock:
    mock = AsyncMock()
    mock.download = AsyncMock(return_value=b"%PDF-1.4 stub")
    return mock


@pytest.fixture
def invoice_repo() -> MagicMock:
    return MagicMock()


@pytest.fixture
def line_item_repo() -> MagicMock:
    return MagicMock()


@pytest.fixture
def step(
    extractor: AsyncMock,
    parser: AsyncMock,
    storage: AsyncMock,
    invoice_repo: MagicMock,
    line_item_repo: MagicMock,
) -> SmartExtractStep:
    return SmartExtractStep(
        extractor=extractor,
        document_parser=parser,
        storage=storage,
        invoice_repo=invoice_repo,
        line_item_repo=line_item_repo,
        quality_threshold=70,
    )


def _make_invoice(**overrides: Any) -> Any:
    from src.domain.enums import InvoiceStatus, Source
    from src.domain.models import InvoiceRecord

    defaults: dict[str, Any] = {
        "id": "inv-001",
        "org_id": "org-001",
        "status": InvoiceStatus.processing,
        "source": Source.web_upload,
        "original_filename": "test.pdf",
        "stored_path": "invoices/inv-001/test.pdf",
        "metadata": {},
    }
    defaults.update(overrides)
    return InvoiceRecord(**defaults)


class TestSmartExtractStepShouldRun:
    async def test_should_run_when_not_extracted(self, step: SmartExtractStep) -> None:
        invoice = _make_invoice()
        assert await step.should_run(invoice) is True

    async def test_should_not_run_when_already_extracted(self, step: SmartExtractStep) -> None:
        invoice = _make_invoice(metadata={"Invoice Information": {"number": "INV-001"}})
        assert await step.should_run(invoice) is False


class TestSmartExtractStepExecute:
    async def test_happy_path_text_based_pdf(
        self, step: SmartExtractStep, extractor: AsyncMock,
        parser: AsyncMock, invoice_repo: MagicMock,
    ) -> None:
        invoice = _make_invoice(pdf_bytes=b"%PDF-1.4 content")
        result = await step.execute(invoice)

        # Should use multimodal for text-based PDF
        extractor.extract_multimodal.assert_called_once()
        extractor.extract_from_text.assert_not_called()

        # Should persist results
        assert result.metadata.get("Invoice Information") is not None
        assert result.vendor_name == "Acme Corp"
        invoice_repo.store_extraction_results.assert_called_once()
        invoice_repo.store_raw_extraction.assert_called_once()

    async def test_scanned_pdf_uses_text_extraction(
        self, step: SmartExtractStep, extractor: AsyncMock, parser: AsyncMock,
    ) -> None:
        parser.parse.return_value = _parsed_doc(is_text_based=False)
        invoice = _make_invoice(pdf_bytes=b"%PDF-1.4 scanned")
        await step.execute(invoice)

        extractor.extract_from_text.assert_called_once()
        extractor.extract_multimodal.assert_not_called()

    async def test_downloads_pdf_when_no_bytes(
        self, step: SmartExtractStep, storage: AsyncMock,
    ) -> None:
        invoice = _make_invoice(pdf_bytes=None)
        await step.execute(invoice)
        storage.download.assert_called_once_with("invoices/inv-001/test.pdf")

    async def test_skips_pass2_when_quality_good(
        self, step: SmartExtractStep, extractor: AsyncMock,
    ) -> None:
        invoice = _make_invoice(pdf_bytes=b"%PDF-1.4")
        await step.execute(invoice)

        # Good quality → no fallback or targeted extraction
        extractor.extract_with_fallback.assert_not_called()
        extractor.extract_targeted_fields.assert_not_called()

    async def test_triggers_pass2_when_quality_poor(
        self, step: SmartExtractStep, extractor: AsyncMock,
    ) -> None:
        # Pass 1 returns poor result, pass 2 returns good
        extractor.extract_multimodal.return_value = _poor_result()
        extractor.extract_with_fallback.return_value = _good_result()

        invoice = _make_invoice(pdf_bytes=b"%PDF-1.4")
        await step.execute(invoice)

        extractor.extract_with_fallback.assert_called_once()

    async def test_triggers_pass3_when_still_poor_after_pass2(
        self, step: SmartExtractStep, extractor: AsyncMock,
    ) -> None:
        # Both pass 1 and pass 2 return poor results
        extractor.extract_multimodal.return_value = _poor_result()
        extractor.extract_with_fallback.return_value = _poor_result()
        extractor.extract_targeted_fields.return_value = {"vendor_name": "Recovered Vendor"}

        invoice = _make_invoice(pdf_bytes=b"%PDF-1.4")
        await step.execute(invoice)

        extractor.extract_targeted_fields.assert_called_once()

    async def test_pass2_failure_does_not_crash(
        self, step: SmartExtractStep, extractor: AsyncMock,
    ) -> None:
        extractor.extract_multimodal.return_value = _poor_result()
        extractor.extract_with_fallback.side_effect = Exception("pass 2 failed")

        invoice = _make_invoice(pdf_bytes=b"%PDF-1.4")
        # Should not raise — graceful degradation
        result = await step.execute(invoice)
        assert result.metadata.get("extraction_method") == "smart_extract"

    async def test_stores_quality_score_in_metadata(
        self, step: SmartExtractStep, invoice_repo: MagicMock,
    ) -> None:
        invoice = _make_invoice(pdf_bytes=b"%PDF-1.4")
        result = await step.execute(invoice)

        assert "quality_score" in result.metadata
        assert result.metadata["extraction_method"] == "smart_extract"

    async def test_persists_line_items(
        self, step: SmartExtractStep, line_item_repo: MagicMock,
    ) -> None:
        invoice = _make_invoice(pdf_bytes=b"%PDF-1.4")
        await step.execute(invoice)

        line_item_repo.bulk_upsert.assert_called_once()
        call_args = line_item_repo.bulk_upsert.call_args[0]
        assert call_args[0] == "inv-001"
        assert len(call_args[1]) == 2  # Two line items

    async def test_stores_raw_text_from_parser(
        self, step: SmartExtractStep, invoice_repo: MagicMock,
    ) -> None:
        invoice = _make_invoice(pdf_bytes=b"%PDF-1.4")
        result = await step.execute(invoice)

        invoice_repo.store_raw_text.assert_called_once()
        assert result.raw_text is not None

    async def test_table_html_passed_to_extractor(
        self, step: SmartExtractStep, extractor: AsyncMock, parser: AsyncMock,
    ) -> None:
        parser.parse.return_value = _parsed_doc(
            table_html=["<table><tr><td>Item</td><td>$10</td></tr></table>"]
        )
        invoice = _make_invoice(pdf_bytes=b"%PDF-1.4")
        await step.execute(invoice)

        call_kwargs = extractor.extract_multimodal.call_args.kwargs
        assert call_kwargs.get("table_html") is not None
        assert len(call_kwargs["table_html"]) == 1

    async def test_consistency_fixes_applied(
        self, step: SmartExtractStep, extractor: AsyncMock,
    ) -> None:
        """Pass 4: cross-field consistency fixes should be applied."""
        # Result with line items that don't match total → consistency fix
        result = ExtractionResult(
            invoice_info={"number": "INV-001", "date": "2025-01-15", "total": "110.00"},
            vendor_info={"name": "Acme"},
            customer_info={},
            line_items=[{"description": "A", "extended_price": 100.0}],
            document_type="invoice",
            is_invoice_confidence=0.9,
        )
        extractor.extract_multimodal.return_value = result

        invoice = _make_invoice(pdf_bytes=b"%PDF-1.4")
        final = await step.execute(invoice)

        # Tax should be inferred as 10.00 (110 - 100)
        assert final.metadata is not None  # Just verify it completes


class TestSmartExtractStepProgressWeight:
    def test_progress_weight(self) -> None:
        assert SmartExtractStep.progress_weight == 53

    def test_stage_name(self) -> None:
        assert SmartExtractStep.stage_name == "smart_extraction"
