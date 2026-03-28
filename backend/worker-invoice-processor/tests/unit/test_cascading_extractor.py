"""Tests for src/adapters/cascading_extractor.py."""

from __future__ import annotations

from typing import Any
from unittest.mock import AsyncMock

import pytest

from src.adapters.cascading_extractor import CascadingLlmExtractor
from src.domain.exceptions import ExtractionError, ProviderError
from src.ports.llm import ExtractionResult


def _make_result(vendor: str = "Acme", number: str = "INV-001") -> ExtractionResult:
    return ExtractionResult(
        invoice_info={"number": number, "date": "2025-01-15", "total": "100.00"},
        vendor_info={"name": vendor},
        customer_info={},
        line_items=[{"description": "Widget", "extended_price": 100.0}],
        document_type="invoice",
        is_invoice_confidence=0.9,
    )


@pytest.fixture
def primary() -> AsyncMock:
    mock = AsyncMock()
    mock.extract_invoice_data = AsyncMock(return_value=_make_result("Primary Vendor"))
    mock.extract_invoice_multimodal = AsyncMock(return_value=_make_result("Primary Vendor"))
    return mock


@pytest.fixture
def fallback() -> AsyncMock:
    mock = AsyncMock()
    mock.extract_invoice_data = AsyncMock(return_value=_make_result("Fallback Vendor"))
    mock.extract_invoice_multimodal = AsyncMock(return_value=_make_result("Fallback Vendor"))
    return mock


@pytest.fixture
def cascade(primary: AsyncMock, fallback: AsyncMock) -> CascadingLlmExtractor:
    return CascadingLlmExtractor(
        primary=primary,
        fallback=fallback,
        primary_name="flash",
        fallback_name="pro",
    )


class TestExtractMultimodal:
    async def test_uses_primary_first(
        self, cascade: CascadingLlmExtractor, primary: AsyncMock, fallback: AsyncMock,
    ) -> None:
        result = await cascade.extract_multimodal(b"pdf-bytes")
        assert result.vendor_info["name"] == "Primary Vendor"
        primary.extract_invoice_multimodal.assert_called_once()
        fallback.extract_invoice_multimodal.assert_not_called()

    async def test_falls_back_on_primary_failure(
        self, cascade: CascadingLlmExtractor, primary: AsyncMock, fallback: AsyncMock,
    ) -> None:
        primary.extract_invoice_multimodal.side_effect = ProviderError("rate limit")
        result = await cascade.extract_multimodal(b"pdf-bytes")
        assert result.vendor_info["name"] == "Fallback Vendor"
        fallback.extract_invoice_multimodal.assert_called_once()

    async def test_raises_when_all_fail(
        self, cascade: CascadingLlmExtractor, primary: AsyncMock, fallback: AsyncMock,
    ) -> None:
        primary.extract_invoice_multimodal.side_effect = ProviderError("fail 1")
        fallback.extract_invoice_multimodal.side_effect = ProviderError("fail 2")
        with pytest.raises(ExtractionError, match="All models failed"):
            await cascade.extract_multimodal(b"pdf-bytes")

    async def test_passes_table_html(
        self, cascade: CascadingLlmExtractor, primary: AsyncMock,
    ) -> None:
        await cascade.extract_multimodal(
            b"pdf-bytes", table_html=["<table><tr><td>X</td></tr></table>"],
        )
        call_kwargs = primary.extract_invoice_multimodal.call_args
        assert call_kwargs.kwargs.get("table_html") is not None


class TestExtractFromText:
    async def test_uses_primary_first(
        self, cascade: CascadingLlmExtractor, primary: AsyncMock,
    ) -> None:
        result = await cascade.extract_from_text("raw text here")
        assert result.vendor_info["name"] == "Primary Vendor"
        primary.extract_invoice_data.assert_called_once()

    async def test_falls_back_on_primary_failure(
        self, cascade: CascadingLlmExtractor, primary: AsyncMock, fallback: AsyncMock,
    ) -> None:
        primary.extract_invoice_data.side_effect = ProviderError("error")
        result = await cascade.extract_from_text("raw text here")
        assert result.vendor_info["name"] == "Fallback Vendor"

    async def test_enriches_text_with_table_html(
        self, cascade: CascadingLlmExtractor, primary: AsyncMock,
    ) -> None:
        await cascade.extract_from_text(
            "raw text", table_html=["<table><tr><td>A</td></tr></table>"],
        )
        call_args = primary.extract_invoice_data.call_args[0]
        assert "Pre-detected table" in call_args[0]


class TestExtractWithFallback:
    async def test_uses_fallback_model(
        self, cascade: CascadingLlmExtractor, primary: AsyncMock, fallback: AsyncMock,
    ) -> None:
        result = await cascade.extract_with_fallback("raw text")
        assert result.vendor_info["name"] == "Fallback Vendor"
        # Primary should NOT be called — this is pass 2
        primary.extract_invoice_data.assert_not_called()

    async def test_tries_multimodal_first_with_pdf_bytes(
        self, cascade: CascadingLlmExtractor, fallback: AsyncMock,
    ) -> None:
        await cascade.extract_with_fallback("raw text", pdf_bytes=b"pdf-bytes")
        fallback.extract_invoice_multimodal.assert_called_once()

    async def test_falls_back_to_text_if_multimodal_fails(
        self, cascade: CascadingLlmExtractor, fallback: AsyncMock,
    ) -> None:
        fallback.extract_invoice_multimodal.side_effect = ProviderError("timeout")
        result = await cascade.extract_with_fallback("raw text", pdf_bytes=b"pdf-bytes")
        assert result.vendor_info["name"] == "Fallback Vendor"
        fallback.extract_invoice_data.assert_called_once()


class TestExtractTargetedFields:
    async def test_extracts_fields_in_parallel(
        self, cascade: CascadingLlmExtractor, fallback: AsyncMock,
    ) -> None:
        # Set up fallback to return results with the field in invoice_info
        fallback.extract_invoice_data = AsyncMock(
            return_value=ExtractionResult(
                invoice_info={"number": "INV-999", "total_amount": 500.0},
                vendor_info={"name": "Found Vendor"},
                customer_info={},
                line_items=[],
            )
        )
        result = await cascade.extract_targeted_fields(
            "raw text", ["vendor_name", "invoice_number"],
        )
        # Should have made 2 parallel calls
        assert fallback.extract_invoice_data.call_count == 2

    async def test_empty_fields_returns_empty(
        self, cascade: CascadingLlmExtractor,
    ) -> None:
        result = await cascade.extract_targeted_fields("raw text", [])
        assert result == {}

    async def test_handles_individual_field_failure(
        self, cascade: CascadingLlmExtractor, fallback: AsyncMock,
    ) -> None:
        call_count = 0

        async def _side_effect(text: str, **kwargs: Any) -> ExtractionResult:
            nonlocal call_count
            call_count += 1
            if call_count == 1:
                raise ProviderError("field extraction failed")
            return ExtractionResult(
                invoice_info={"number": "INV-001"},
                vendor_info={"name": "Recovered"},
                customer_info={},
                line_items=[],
            )

        fallback.extract_invoice_data = AsyncMock(side_effect=_side_effect)
        result = await cascade.extract_targeted_fields(
            "raw text", ["total_amount", "vendor_name"],
        )
        # One field failed, one succeeded
        assert len(result) >= 1
