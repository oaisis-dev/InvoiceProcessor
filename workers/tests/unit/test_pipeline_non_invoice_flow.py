"""Pipeline flow simulation: non-invoice vs invoice document.

Traces which steps run and which are skipped when a non-invoice
document (e.g., a menu) goes through the pipeline, compared to
a normal invoice.
"""

from __future__ import annotations

from typing import Any
from unittest.mock import MagicMock

import pytest
from src.domain.enums import InvoiceStatus, Source
from src.domain.models import InvoiceRecord
from src.pipeline.steps.classify import ClassifyStep
from src.pipeline.steps.duplicate_check import DuplicateCheckStep
from src.pipeline.steps.validate import ValidateStep
from src.pipeline.steps.verify_document import VerifyDocumentStep


def _make_invoice(**overrides: object) -> InvoiceRecord:
    defaults: dict[str, Any] = {
        "id": "inv-sim-001",
        "org_id": "org-001",
        "status": InvoiceStatus.processing,
        "source": Source.web_upload,
        "original_filename": "test.pdf",
        "stored_path": "invoices/inv-sim-001/test.pdf",
        "raw_text": "some text",
        "metadata": {},
    }
    defaults.update(overrides)
    return InvoiceRecord(**defaults)  # type: ignore[arg-type]


def _mock_repos() -> tuple[MagicMock, MagicMock]:
    invoice_repo = MagicMock()
    line_item_repo = MagicMock()
    line_item_repo.has_classified_items.return_value = False
    return invoice_repo, line_item_repo


# --------------------------------------------------------------------------
# Scenario 1: Menu detected by LLM (document_type="menu", confidence=0.05)
# --------------------------------------------------------------------------


class TestNonInvoiceMenuFlow:
    """Simulates a menu PDF going through the pipeline after extraction."""

    @pytest.fixture
    def menu_invoice(self) -> InvoiceRecord:
        """Invoice record as it would look AFTER ExtractStep for a menu."""
        return _make_invoice(
            metadata={
                "Invoice Information": {"number": None, "date": None, "total": None},
                "Vendor Information": {"name": "Joe's Diner"},
                "Customer Information": {},
                "document_type": "menu",
                "is_invoice_confidence": 0.05,
            },
            vendor_name="Joe's Diner",
            invoice_number=None,
            total_amount=None,
        )

    @pytest.mark.asyncio
    async def test_verify_step_flags_as_non_invoice(self, menu_invoice: InvoiceRecord) -> None:
        invoice_repo, _ = _mock_repos()
        step = VerifyDocumentStep(invoice_repo)

        assert await step.should_run(menu_invoice) is True

        updated = await step.execute(menu_invoice)

        assert updated.is_non_invoice is True
        assert updated.metadata["document_verified"] is True
        assert updated.metadata["non_invoice_recommendation"]["document_type"] == "menu"
        invoice_repo.update_non_invoice_flag.assert_called_once_with("inv-sim-001", True)

    @pytest.mark.asyncio
    async def test_duplicate_check_skipped(self, menu_invoice: InvoiceRecord) -> None:
        invoice_repo, _ = _mock_repos()
        menu_invoice.is_non_invoice = True

        step = DuplicateCheckStep(invoice_repo)
        assert await step.should_run(menu_invoice) is False

    @pytest.mark.asyncio
    async def test_classify_skipped(self, menu_invoice: InvoiceRecord) -> None:
        _, line_item_repo = _mock_repos()
        menu_invoice.is_non_invoice = True

        step = ClassifyStep(MagicMock(), line_item_repo, MagicMock())
        assert await step.should_run(menu_invoice) is False

    @pytest.mark.asyncio
    async def test_validate_skipped(self, menu_invoice: InvoiceRecord) -> None:
        invoice_repo, line_item_repo = _mock_repos()
        menu_invoice.is_non_invoice = True

        step = ValidateStep(invoice_repo, line_item_repo)
        assert await step.should_run(menu_invoice) is False

    @pytest.mark.asyncio
    async def test_full_flow_trace(self, menu_invoice: InvoiceRecord) -> None:
        """Simulate the orchestrator loop and trace step execution."""
        invoice_repo, line_item_repo = _mock_repos()

        steps = [
            ("verification", VerifyDocumentStep(invoice_repo)),
            ("duplicate_check", DuplicateCheckStep(invoice_repo)),
            ("classify", ClassifyStep(MagicMock(), line_item_repo, MagicMock())),
            ("validate", ValidateStep(invoice_repo, line_item_repo)),
        ]

        executed: list[str] = []
        skipped: list[str] = []

        invoice = menu_invoice
        for name, step in steps:
            if await step.should_run(invoice):
                invoice = await step.execute(invoice)
                executed.append(name)
            else:
                skipped.append(name)

        assert executed == ["verification"]
        assert skipped == ["duplicate_check", "classify", "validate"]
        assert invoice.is_non_invoice is True


# --------------------------------------------------------------------------
# Scenario 2: Packing slip with mixed-case type from Gemini
# --------------------------------------------------------------------------


class TestNonInvoicePackingSlipFlow:
    """Verifies case-insensitive detection for packing slips."""

    @pytest.mark.asyncio
    async def test_mixed_case_packing_slip_detected(self) -> None:
        invoice = _make_invoice(
            metadata={
                "Invoice Information": {"number": None, "date": None, "total": None},
                "Vendor Information": {"name": "Supplier Inc"},
                "Customer Information": {},
                "document_type": "Packing_Slip",  # Mixed case from Gemini
                "is_invoice_confidence": 0.08,
            },
        )
        invoice_repo, _ = _mock_repos()
        step = VerifyDocumentStep(invoice_repo)

        updated = await step.execute(invoice)

        assert updated.is_non_invoice is True
        assert updated.metadata["non_invoice_recommendation"]["document_type"] == "packing_slip"


# --------------------------------------------------------------------------
# Scenario 3: Low-confidence invoice (confidence < 0.3)
# --------------------------------------------------------------------------


class TestLowConfidenceInvoiceFlow:
    """Document says 'invoice' but with very low confidence."""

    @pytest.mark.asyncio
    async def test_low_confidence_flags_as_non_invoice(self) -> None:
        invoice = _make_invoice(
            metadata={
                "Invoice Information": {
                    "number": "INV-001",
                    "date": "2025-01-01",
                    "total": "50.00",
                },
                "Vendor Information": {"name": "Acme"},
                "Customer Information": {},
                "document_type": "invoice",
                "is_invoice_confidence": 0.15,
            },
            vendor_name="Acme",
            invoice_number="INV-001",
            total_amount=50.0,
        )
        invoice_repo, line_item_repo = _mock_repos()

        steps = [
            ("verification", VerifyDocumentStep(invoice_repo)),
            ("duplicate_check", DuplicateCheckStep(invoice_repo)),
            ("classify", ClassifyStep(MagicMock(), line_item_repo, MagicMock())),
            ("validate", ValidateStep(invoice_repo, line_item_repo)),
        ]

        executed: list[str] = []
        skipped: list[str] = []

        for name, step in steps:
            if await step.should_run(invoice):
                invoice = await step.execute(invoice)
                executed.append(name)
            else:
                skipped.append(name)

        assert executed == ["verification"]
        assert skipped == ["duplicate_check", "classify", "validate"]
        assert invoice.is_non_invoice is True


# --------------------------------------------------------------------------
# Scenario 4: Heuristic fallback — all key fields missing
# --------------------------------------------------------------------------


class TestHeuristicFallbackFlow:
    """Document has no type info but all key fields are missing."""

    @pytest.mark.asyncio
    async def test_all_fields_missing_flags_as_non_invoice(self) -> None:
        invoice = _make_invoice(
            metadata={
                "Invoice Information": {"number": None, "date": None, "total": None},
                "Vendor Information": {"name": None},
                "Customer Information": {},
                # No document_type or is_invoice_confidence (legacy data)
            },
        )
        invoice_repo, line_item_repo = _mock_repos()

        steps = [
            ("verification", VerifyDocumentStep(invoice_repo)),
            ("duplicate_check", DuplicateCheckStep(invoice_repo)),
            ("classify", ClassifyStep(MagicMock(), line_item_repo, MagicMock())),
            ("validate", ValidateStep(invoice_repo, line_item_repo)),
        ]

        executed: list[str] = []
        skipped: list[str] = []

        for name, step in steps:
            if await step.should_run(invoice):
                invoice = await step.execute(invoice)
                executed.append(name)
            else:
                skipped.append(name)

        assert executed == ["verification"]
        assert skipped == ["duplicate_check", "classify", "validate"]
        assert invoice.is_non_invoice is True


# --------------------------------------------------------------------------
# Scenario 5: Normal invoice — all steps should run
# --------------------------------------------------------------------------


class TestNormalInvoiceFlow:
    """A real invoice should pass verification and run all steps."""

    @pytest.mark.asyncio
    async def test_normal_invoice_runs_all_steps(self) -> None:
        invoice = _make_invoice(
            metadata={
                "Invoice Information": {
                    "number": "INV-500",
                    "date": "2025-03-01",
                    "total": "1,250.00",
                },
                "Vendor Information": {"name": "Acme Corp"},
                "Customer Information": {"name": "Test Customer"},
                "document_type": "invoice",
                "is_invoice_confidence": 0.92,
            },
            vendor_name="Acme Corp",
            invoice_number="INV-500",
            total_amount=1250.00,
        )
        invoice_repo, line_item_repo = _mock_repos()

        verify_step = VerifyDocumentStep(invoice_repo)
        dup_step = DuplicateCheckStep(invoice_repo)
        classify_step = ClassifyStep(MagicMock(), line_item_repo, MagicMock())
        validate_step = ValidateStep(invoice_repo, line_item_repo)

        # Verification should run and NOT flag
        assert await verify_step.should_run(invoice) is True
        invoice = await verify_step.execute(invoice)
        assert invoice.is_non_invoice is False
        assert invoice.metadata["document_verified"] is True

        # Downstream steps should all want to run
        assert await dup_step.should_run(invoice) is True
        assert await classify_step.should_run(invoice) is True
        assert await validate_step.should_run(invoice) is True
