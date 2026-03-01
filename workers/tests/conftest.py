from __future__ import annotations

from typing import Any

import pytest
from src.domain.enums import InvoiceStatus, Source
from src.domain.events import PubSubMessage
from src.domain.models import InvoiceRecord, LineItem
from src.ports.llm import ExtractionResult
from src.ports.ocr import OcrResult

# ---------------------------------------------------------------------------
# Stub providers (implement port protocols via structural typing)
# ---------------------------------------------------------------------------


class StubOcrProvider:
    """Returns deterministic OCR results for testing."""

    def __init__(self, raw_text: str = "stub ocr text", confidence: float = 0.95) -> None:
        self.raw_text = raw_text
        self.confidence = confidence
        self.call_count = 0

    async def extract_text(self, pdf_bytes: bytes) -> OcrResult:
        self.call_count += 1
        return OcrResult(raw_text=self.raw_text, page_count=1, confidence=self.confidence)


class StubLlmExtractor:
    """Returns deterministic extraction results for testing."""

    def __init__(self) -> None:
        self.call_count = 0

    async def extract_invoice_data(self, raw_text: str) -> ExtractionResult:
        self.call_count += 1
        return ExtractionResult(
            invoice_info={"number": "TEST-001", "date": "2025-01-01", "total": "0.00"},
            vendor_info={"name": "Test Vendor", "address": "123 Test St"},
            customer_info={"name": "Test Customer", "address": "456 Sample Ave"},
            line_items=[
                {
                    "quantity": 1,
                    "size": "1",
                    "unit": "EA",
                    "description": "Test Item",
                    "item_code": "TEST-001",
                    "unit_price": 0.00,
                    "extended_price": 0.00,
                }
            ],
            raw_response="{}",
            document_type="invoice",
            is_invoice_confidence=0.95,
        )


class StubLlmClassifier:
    """Returns deterministic classification results for testing."""

    def __init__(self) -> None:
        self.call_count = 0

    async def classify_items(self, items: list[dict[str, Any]]) -> dict[str, str]:
        self.call_count += 1
        return {str(i): "COS-OTHER" for i in range(len(items))}


class StubFileStorage:
    """In-memory file storage for testing."""

    def __init__(self) -> None:
        self.files: dict[str, bytes] = {}

    async def download(self, stored_path: str) -> bytes:
        return self.files.get(stored_path, b"%PDF-1.4 stub")

    async def upload(self, path: str, data: bytes, content_type: str) -> str:
        self.files[path] = data
        return path


class StubMessagePublisher:
    """Captures published messages for testing."""

    def __init__(self) -> None:
        self.messages: list[PubSubMessage] = []

    async def publish(self, message: PubSubMessage) -> str:
        self.messages.append(message)
        return f"msg-{len(self.messages)}"


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture
def stub_ocr() -> StubOcrProvider:
    return StubOcrProvider()


@pytest.fixture
def stub_extractor() -> StubLlmExtractor:
    return StubLlmExtractor()


@pytest.fixture
def stub_classifier() -> StubLlmClassifier:
    return StubLlmClassifier()


@pytest.fixture
def stub_storage() -> StubFileStorage:
    return StubFileStorage()


@pytest.fixture
def stub_publisher() -> StubMessagePublisher:
    return StubMessagePublisher()


@pytest.fixture
def sample_invoice() -> InvoiceRecord:
    return InvoiceRecord(
        id="test-invoice-001",
        org_id="test-org-001",
        status=InvoiceStatus.queued,
        source=Source.web_upload,
        original_filename="test-invoice.pdf",
        stored_path="invoices/test-invoice-001/test-invoice.pdf",
    )


@pytest.fixture
def sample_line_items() -> list[LineItem]:
    return [
        LineItem(
            id="li-001",
            invoice_id="test-invoice-001",
            sort_order=1,
            quantity=2.0,
            unit="CS",
            description="Test Item A",
            item_code="A001",
            extended_price=25.50,
        ),
        LineItem(
            id="li-002",
            invoice_id="test-invoice-001",
            sort_order=2,
            quantity=1.0,
            unit="EA",
            description="Test Item B",
            item_code="B002",
            extended_price=10.00,
        ),
    ]
