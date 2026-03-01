from __future__ import annotations

from unittest.mock import MagicMock

import pytest
from src.domain.enums import InvoiceStatus, Source
from src.domain.models import InvoiceRecord
from src.pipeline.steps.verify_document import VerifyDocumentStep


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
            "document_type": "invoice",
            "is_invoice_confidence": 0.95,
        },
    }
    defaults.update(overrides)
    return InvoiceRecord(**defaults)  # type: ignore[arg-type]


def _make_repo() -> MagicMock:
    return MagicMock()


class TestShouldRun:
    @pytest.mark.asyncio
    async def test_should_run_true_when_not_verified(self) -> None:
        repo = _make_repo()
        step = VerifyDocumentStep(repo)
        invoice = _make_invoice()
        assert await step.should_run(invoice) is True

    @pytest.mark.asyncio
    async def test_should_run_false_when_already_verified(self) -> None:
        repo = _make_repo()
        step = VerifyDocumentStep(repo)
        metadata = {
            "Invoice Information": {"number": "1"},
            "document_verified": True,
        }
        invoice = _make_invoice(metadata=metadata)
        assert await step.should_run(invoice) is False


class TestNonInvoiceDetection:
    @pytest.mark.asyncio
    async def test_invoice_type_no_flag(self) -> None:
        """Document classified as 'invoice' with high confidence is not flagged."""
        repo = _make_repo()
        step = VerifyDocumentStep(repo)
        invoice = _make_invoice()

        result = await step.execute(invoice)

        assert result.is_non_invoice is False
        repo.update_non_invoice_flag.assert_called_once_with("inv-001", False)
        assert result.metadata["document_verified"] is True
        assert result.metadata.get("is_non_invoice") is False

    @pytest.mark.asyncio
    async def test_non_invoice_type_flags_correctly(self) -> None:
        """Document classified as 'menu' by LLM is flagged as non-invoice."""
        repo = _make_repo()
        step = VerifyDocumentStep(repo)
        metadata = {
            "Invoice Information": {},
            "Vendor Information": {},
            "document_type": "menu",
            "is_invoice_confidence": 0.1,
        }
        invoice = _make_invoice(metadata=metadata)

        result = await step.execute(invoice)

        assert result.is_non_invoice is True
        repo.update_non_invoice_flag.assert_called_once_with("inv-001", True)
        assert result.metadata["document_verified"] is True
        assert result.metadata["is_non_invoice"] is True
        rec = result.metadata["non_invoice_recommendation"]
        assert rec["type"] == "non_invoice_detected"
        assert "menu" in rec["message"]

    @pytest.mark.asyncio
    async def test_packing_slip_flags(self) -> None:
        """packing_slip document type is flagged as non-invoice."""
        repo = _make_repo()
        step = VerifyDocumentStep(repo)
        metadata = {
            "Invoice Information": {"number": "PS-001"},
            "Vendor Information": {"name": "Sysco"},
            "document_type": "packing_slip",
            "is_invoice_confidence": 0.2,
        }
        invoice = _make_invoice(metadata=metadata)

        result = await step.execute(invoice)

        assert result.is_non_invoice is True
        rec = result.metadata["non_invoice_recommendation"]
        assert "packing slip" in rec["message"]

    @pytest.mark.asyncio
    async def test_purchase_order_flags(self) -> None:
        """purchase_order document type is flagged as non-invoice."""
        repo = _make_repo()
        step = VerifyDocumentStep(repo)
        metadata = {
            "Invoice Information": {"number": "PO-100"},
            "Vendor Information": {"name": "Vendor A"},
            "document_type": "purchase_order",
            "is_invoice_confidence": 0.15,
        }
        invoice = _make_invoice(metadata=metadata)

        result = await step.execute(invoice)

        assert result.is_non_invoice is True

    @pytest.mark.asyncio
    async def test_low_confidence_invoice_flags(self) -> None:
        """Invoice type with confidence below threshold is flagged."""
        repo = _make_repo()
        step = VerifyDocumentStep(repo)
        metadata = {
            "Invoice Information": {"number": "X-001"},
            "Vendor Information": {"name": "Unknown"},
            "document_type": "invoice",
            "is_invoice_confidence": 0.2,
        }
        invoice = _make_invoice(metadata=metadata)

        result = await step.execute(invoice)

        assert result.is_non_invoice is True

    @pytest.mark.asyncio
    async def test_heuristic_all_fields_missing(self) -> None:
        """When ALL key fields are missing and no LLM type, heuristic flags."""
        repo = _make_repo()
        step = VerifyDocumentStep(repo)
        metadata = {
            "Invoice Information": {},
            "Vendor Information": {},
            "document_type": "invoice",
            "is_invoice_confidence": 0.95,
        }
        invoice = _make_invoice(metadata=metadata)

        result = await step.execute(invoice)

        assert result.is_non_invoice is True

    @pytest.mark.asyncio
    async def test_partial_fields_present_no_heuristic_flag(self) -> None:
        """When SOME key fields are present, heuristic does NOT flag."""
        repo = _make_repo()
        step = VerifyDocumentStep(repo)
        metadata = {
            "Invoice Information": {"number": "INV-100"},
            "Vendor Information": {},
            "document_type": "invoice",
            "is_invoice_confidence": 0.85,
        }
        invoice = _make_invoice(metadata=metadata)

        result = await step.execute(invoice)

        assert result.is_non_invoice is False

    @pytest.mark.asyncio
    async def test_stores_recommendation_in_metadata(self) -> None:
        """Non-invoice recommendation is stored in metadata for the UI."""
        repo = _make_repo()
        step = VerifyDocumentStep(repo)
        metadata = {
            "Invoice Information": {},
            "Vendor Information": {},
            "document_type": "receipt",
            "is_invoice_confidence": 0.15,
        }
        invoice = _make_invoice(metadata=metadata)

        result = await step.execute(invoice)

        rec = result.metadata["non_invoice_recommendation"]
        assert rec["type"] == "non_invoice_detected"
        assert rec["document_type"] == "receipt"
        assert rec["is_invoice_confidence"] == 0.15
        assert "receipt" in rec["message"]

    @pytest.mark.asyncio
    async def test_backward_compat_no_document_type(self) -> None:
        """Legacy data without document_type is treated as invoice."""
        repo = _make_repo()
        step = VerifyDocumentStep(repo)
        metadata = {
            "Invoice Information": {"number": "INV-001", "date": "2025-01-01", "total": "50.00"},
            "Vendor Information": {"name": "Vendor"},
        }
        invoice = _make_invoice(metadata=metadata)

        result = await step.execute(invoice)

        assert result.is_non_invoice is False
        assert "non_invoice_recommendation" not in result.metadata

    @pytest.mark.asyncio
    async def test_credit_memo_flags(self) -> None:
        """credit_memo document type is flagged as non-invoice."""
        repo = _make_repo()
        step = VerifyDocumentStep(repo)
        metadata = {
            "Invoice Information": {"number": "CM-001"},
            "Vendor Information": {"name": "Vendor"},
            "document_type": "credit_memo",
            "is_invoice_confidence": 0.1,
        }
        invoice = _make_invoice(metadata=metadata)

        result = await step.execute(invoice)

        assert result.is_non_invoice is True

    @pytest.mark.asyncio
    async def test_metadata_persisted_to_db(self) -> None:
        """Verify that update_metadata is called with the right keys."""
        repo = _make_repo()
        step = VerifyDocumentStep(repo)
        invoice = _make_invoice()

        await step.execute(invoice)

        repo.update_metadata.assert_called_once()
        call_args = repo.update_metadata.call_args[0]
        assert call_args[0] == "inv-001"
        updates = call_args[1]
        assert updates["document_verified"] is True
        assert updates["is_non_invoice"] is False
