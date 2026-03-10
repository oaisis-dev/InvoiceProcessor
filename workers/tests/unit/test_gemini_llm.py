from __future__ import annotations

import pytest
from src.adapters.gemini_llm import (
    GeminiLlmClassifier,
    GeminiLlmExtractor,
    _stub_classification,
    _stub_extraction,
)
from src.ports.llm import HeaderExtractionSchema


class TestGeminiLlmExtractorTestMode:
    """Tests for the Gemini extractor in test mode (no API calls)."""

    @pytest.mark.asyncio
    async def test_extract_returns_stub_in_test_mode(self) -> None:
        extractor = GeminiLlmExtractor(api_key="fake", test_mode=True)
        result = await extractor.extract_invoice_data("some raw text")

        assert result.invoice_info["number"] == "TEST-001"
        assert result.vendor_info["name"] == "Test Vendor"
        assert result.customer_info["name"] == "Test Customer"
        assert len(result.line_items) == 1
        assert result.line_items[0]["description"] == "Test Item"

    @pytest.mark.asyncio
    async def test_extract_stub_has_raw_response(self) -> None:
        extractor = GeminiLlmExtractor(api_key="fake", test_mode=True)
        result = await extractor.extract_invoice_data("text")
        assert result.raw_response == "{}"

    @pytest.mark.asyncio
    async def test_extract_with_page_texts_returns_stub_in_test_mode(self) -> None:
        """Batched extraction path also returns stub in test mode."""
        extractor = GeminiLlmExtractor(api_key="fake", test_mode=True)
        pages = [f"page {i}" for i in range(10)]
        result = await extractor.extract_invoice_data("full text", page_texts=pages)

        assert result.invoice_info["number"] == "TEST-001"
        assert len(result.line_items) == 1

    @pytest.mark.asyncio
    async def test_client_not_created_in_test_mode(self) -> None:
        """In test mode, no genai.Client should be created (avoids needing real key)."""
        extractor = GeminiLlmExtractor(api_key="fake", test_mode=True)
        assert extractor._client is None


class TestGeminiLlmClassifierTestMode:
    """Tests for the Gemini classifier in test mode (no API calls)."""

    @pytest.mark.asyncio
    async def test_classify_returns_cos_other_in_test_mode(self) -> None:
        classifier = GeminiLlmClassifier(api_key="fake", test_mode=True)
        items = [
            {"item_code": "A001", "description": "Chicken Wings"},
            {"item_code": "B002", "description": "Paper Plates"},
        ]
        result = await classifier.classify_items(items)

        assert result == {"A001": "COS-OTHER", "B002": "COS-OTHER"}

    @pytest.mark.asyncio
    async def test_classify_empty_items_in_test_mode(self) -> None:
        classifier = GeminiLlmClassifier(api_key="fake", test_mode=True)
        result = await classifier.classify_items([])
        assert result == {}

    @pytest.mark.asyncio
    async def test_classify_uses_serial_when_no_item_code(self) -> None:
        classifier = GeminiLlmClassifier(api_key="fake", test_mode=True)
        items = [
            {"description": "No code item"},
        ]
        result = await classifier.classify_items(items)
        assert result == {"ITEM-1": "COS-OTHER"}

    @pytest.mark.asyncio
    async def test_client_not_created_in_test_mode(self) -> None:
        classifier = GeminiLlmClassifier(api_key="fake", test_mode=True)
        assert classifier._client is None


class TestStubFunctions:
    def test_stub_extraction_structure(self) -> None:
        result = _stub_extraction()
        assert "number" in result.invoice_info
        assert "name" in result.vendor_info
        assert "name" in result.customer_info
        assert len(result.line_items) >= 1

    def test_stub_extraction_line_item_uses_canonical_keys(self) -> None:
        result = _stub_extraction()
        item = result.line_items[0]
        assert "quantity" in item, "Stub should use 'quantity', not 'qty'"
        assert "item_code" in item, "Stub should use 'item_code', not 'code'"
        assert isinstance(item["quantity"], (int, float))

    def test_stub_extraction_line_item_has_tax_amount(self) -> None:
        result = _stub_extraction()
        item = result.line_items[0]
        assert "tax_amount" in item

    def test_stub_classification_with_codes(self) -> None:
        items = [{"item_code": "X1"}, {"item_code": "X2"}]
        result = _stub_classification(items)
        assert result == {"X1": "COS-OTHER", "X2": "COS-OTHER"}

    def test_stub_classification_without_codes(self) -> None:
        items = [{"description": "A"}, {"description": "B"}]
        result = _stub_classification(items)
        assert result == {"ITEM-1": "COS-OTHER", "ITEM-2": "COS-OTHER"}


class TestBatchedExtractionMerge:
    def test_merge_page_headers_prefers_first_identity_last_financial(self) -> None:
        headers = [
            HeaderExtractionSchema(
                invoice_information={
                    "number": "INV-1",
                    "date": "2026-02-01",
                    "subtotal": "100.00",
                },
                vendor_information={"name": "Cisco"},
                customer_information={"name": "Store A"},
                document_classification={
                    "document_type": "invoice",
                    "is_invoice_confidence": 0.95,
                },
                numeric_confidence={"subtotal": 0.8, "total": 0.75},
            ),
            HeaderExtractionSchema(
                invoice_information={
                    "number": "INV-1-PAGE2",
                    "subtotal": "120.00",
                    "total": "126.92",
                },
                vendor_information={"name": "Cisco Updated"},
                customer_information={"name": "Store A Updated"},
                document_classification={
                    "document_type": "invoice",
                    "is_invoice_confidence": 0.9,
                },
                numeric_confidence={"subtotal": 0.86, "total": 0.88},
            ),
        ]

        merged = GeminiLlmExtractor._merge_page_headers(headers)
        info = merged.invoice_information.model_dump(exclude_none=True)
        vendor = merged.vendor_information.model_dump(exclude_none=True)
        customer = merged.customer_information.model_dump(exclude_none=True)
        numeric = merged.numeric_confidence.model_dump(exclude_none=True)  # type: ignore[union-attr]

        assert info["number"] == "INV-1"
        assert info["subtotal"] == "120.00"
        assert info["total"] == "126.92"
        assert vendor["name"] == "Cisco"
        assert customer["name"] == "Store A"
        assert numeric["subtotal"] == 0.86
        assert numeric["total"] == 0.88
