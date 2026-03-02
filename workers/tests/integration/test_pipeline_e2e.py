"""End-to-end integration test — full flow from HTTP POST to pipeline completion.

Tests the real wiring: HTTP request → Pub/Sub decode → pipeline orchestrator →
all 5 steps (rotate, OCR, extract, validate, classify) → status updates.

External dependencies (Supabase, GCS, Vision API, Gemini) are mocked at the
adapter/repository boundary. The LLM adapters use INVOICE_TEST_MODE stubs.
"""

from __future__ import annotations

import base64
import json
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from src.domain.enums import InvoiceStatus
from src.domain.models import InvoiceRecord, LineItem
from src.pipeline.orchestrator import InvoicePipeline
from src.pipeline.steps.classify import ClassifyStep
from src.pipeline.steps.extract import ExtractStep
from src.pipeline.steps.ocr import OcrStep
from src.pipeline.steps.rotate_pdf import RotatePdfStep
from src.pipeline.steps.validate import ValidateStep
from src.ports.ocr import OcrResult
from src.vendors.account_mapping import AccountMapper


def _make_envelope(payload: dict) -> dict:
    """Create a Pub/Sub push envelope."""
    data = base64.b64encode(json.dumps(payload).encode()).decode()
    return {"message": {"data": data, "messageId": "integration-test-msg"}}


def _make_invoice(
    invoice_id: str = "inv-e2e-001",
    org_id: str = "org-e2e-001",
    status: str = "queued",
) -> InvoiceRecord:
    return InvoiceRecord(
        id=invoice_id,
        org_id=org_id,
        status=status,
        source="web_upload",
        original_filename="test-invoice.pdf",
        stored_path="invoices/inv-e2e-001/test-invoice.pdf",
        metadata={},
        raw_text=None,
    )


def _make_line_item(
    invoice_id: str = "inv-e2e-001",
    sort_order: int = 1,
    description: str = "Test Item",
    extended_price: float = 0.00,
    category: str | None = None,
    item_code: str | None = None,
    tax_amount: float | None = None,
) -> LineItem:
    return LineItem(
        id=f"li-{sort_order}",
        invoice_id=invoice_id,
        sort_order=sort_order,
        quantity=1.0,
        size="1",
        unit="EA",
        description=description,
        item_code=item_code,
        unit_price=0.00,
        extended_price=extended_price,
        tax_amount=tax_amount,
        category=category,
    )


@pytest.fixture
def mock_repos():
    """Create mocked repositories that track calls."""
    invoice_repo = MagicMock()
    line_item_repo = MagicMock()
    job_repo = MagicMock()
    vendor_rule_repo = MagicMock()

    # Invoice repo defaults
    invoice = _make_invoice()
    invoice_repo.get_by_id.return_value = invoice
    invoice_repo.update_status.return_value = None
    invoice_repo.update_processing_stage.return_value = None
    invoice_repo.store_raw_text.return_value = None
    invoice_repo.store_extraction_results.return_value = None
    invoice_repo.update_metadata.return_value = None
    invoice_repo.update_progress.return_value = None
    invoice_repo.set_processed_at.return_value = None

    # Job repo defaults
    job_repo.release_stale_locks.return_value = 0
    job_repo.acquire_lock.return_value = "job-e2e-001"
    job_repo.update_stage.return_value = None
    job_repo.complete.return_value = None
    job_repo.fail.return_value = None

    # Line item repo defaults — returns items after extraction step
    line_item_repo.bulk_upsert.return_value = 1
    line_item_repo.get_by_invoice_id.return_value = [
        _make_line_item(description="Test Item", extended_price=0.00)
    ]
    line_item_repo.has_classified_items.return_value = False

    # Vendor rule repo — no mapping configured
    vendor_rule_repo.get_account_mapping.return_value = {}

    return invoice_repo, line_item_repo, job_repo, vendor_rule_repo


@pytest.fixture
def mock_storage():
    """Mock GCS storage that returns fake PDF bytes."""
    storage = AsyncMock()
    storage.download.return_value = b"%PDF-1.4 fake pdf content"
    storage.upload.return_value = "invoices/inv-e2e-001/test-invoice.pdf"
    return storage


@pytest.fixture
def mock_ocr_provider():
    """Mock OCR provider that returns sample text."""
    ocr = AsyncMock()
    ocr.extract_text.return_value = OcrResult(
        raw_text=(
            "INVOICE #TEST-001\nDate: 2025-01-01\n"
            "Vendor: Test Vendor\nTotal: $100.00\n"
            "Item: Test Item  $100.00"
        ),
        page_count=1,
        confidence=0.95,
    )
    return ocr


@pytest.fixture
def pipeline_and_repos(mock_repos, mock_storage, mock_ocr_provider):
    """Wire up a real pipeline with mocked dependencies."""
    invoice_repo, line_item_repo, job_repo, vendor_rule_repo = mock_repos

    # Real LLM adapters in test mode (return deterministic stubs)
    from src.adapters.gemini_llm import GeminiLlmClassifier, GeminiLlmExtractor

    extractor = GeminiLlmExtractor(api_key="fake-key", test_mode=True)
    classifier = GeminiLlmClassifier(api_key="fake-key", test_mode=True)
    account_mapper = AccountMapper(vendor_rule_repo)

    # Wire up real pipeline steps with mocked deps
    steps = [
        RotatePdfStep(mock_storage, invoice_repo),
        OcrStep(mock_storage, mock_ocr_provider, invoice_repo),
        ExtractStep(extractor, invoice_repo, line_item_repo),
        ValidateStep(invoice_repo, line_item_repo),
        ClassifyStep(classifier, line_item_repo, account_mapper),
    ]

    pipeline = InvoicePipeline(steps, invoice_repo, job_repo)
    return pipeline, invoice_repo, line_item_repo, job_repo


@pytest.fixture
def client(pipeline_and_repos) -> httpx.AsyncClient:
    """Create an HTTP test client with the real FastAPI app + mocked pipeline."""
    from src.main import app

    pipeline = pipeline_and_repos[0]
    app.state.pipeline = pipeline
    transport = httpx.ASGITransport(app=app)  # type: ignore[arg-type]
    return httpx.AsyncClient(transport=transport, base_url="http://test")


class TestFullPipelineE2E:
    """Integration tests that exercise the full pipeline through HTTP."""

    @pytest.mark.asyncio
    @patch("src.pipeline.steps.rotate_pdf.auto_rotate", return_value=(b"fake-pdf", False))
    async def test_happy_path_all_steps_run(
        self,
        mock_auto_rotate,
        client: httpx.AsyncClient,
        pipeline_and_repos,
        mock_storage,
        mock_ocr_provider,
    ) -> None:
        """Full pipeline: HTTP POST → all 5 steps → status=ready_for_review."""
        pipeline, invoice_repo, line_item_repo, job_repo = pipeline_and_repos

        envelope = _make_envelope({
            "invoice_id": "inv-e2e-001",
            "org_id": "org-e2e-001",
            "attempt": 1,
        })

        response = await client.post("/process", json=envelope)

        assert response.status_code == 200
        assert response.text == "OK"

        # Verify lock was acquired
        job_repo.acquire_lock.assert_called_once_with("inv-e2e-001", 1)

        # Verify status transitions
        status_calls = invoice_repo.update_status.call_args_list
        assert len(status_calls) == 2
        # First call: set to processing
        assert status_calls[0].args == ("inv-e2e-001", InvoiceStatus.processing)
        # Second call: set to ready_for_review
        assert status_calls[1].args == ("inv-e2e-001", InvoiceStatus.ready_for_review)

        # Verify processing stages were set (one per step that ran)
        stage_calls = invoice_repo.update_processing_stage.call_args_list
        stages = [call.args[1] for call in stage_calls]
        assert stages == ["rotate_pdf", "ocr", "extraction", "validation", "classification"]

        # Verify Step 1: Rotate PDF
        mock_storage.download.assert_called()
        mock_auto_rotate.assert_called_once()
        invoice_repo.update_metadata.assert_any_call(
            "inv-e2e-001", {"rotation_checked": True, "was_rotated": False}
        )

        # Verify Step 2: OCR
        mock_ocr_provider.extract_text.assert_called_once()
        invoice_repo.store_raw_text.assert_called_once()

        # Verify Step 3: Extract (test mode stubs)
        invoice_repo.store_extraction_results.assert_called_once()
        extract_call = invoice_repo.store_extraction_results.call_args
        assert extract_call.kwargs["invoice_id"] == "inv-e2e-001"
        assert extract_call.kwargs["vendor_name"] == "Test Vendor"
        assert extract_call.kwargs["invoice_number"] == "TEST-001"

        # Verify Step 3 persisted line items
        line_item_repo.bulk_upsert.assert_called()

        # Verify Step 4: Validate — persisted validated flag
        invoice_repo.update_metadata.assert_any_call("inv-e2e-001", {"validated": True})

        # Verify Step 5: Classify — persisted classified items
        assert line_item_repo.bulk_upsert.call_count >= 2  # extract + classify

        # Verify pipeline completed
        job_repo.complete.assert_called_once_with("job-e2e-001")
        invoice_repo.set_processed_at.assert_called_once()

        # Verify progress reached 100
        progress_calls = invoice_repo.update_progress.call_args_list
        final_progress = progress_calls[-1].args[1]
        assert final_progress == 100

    @pytest.mark.asyncio
    async def test_terminal_status_skips_processing(
        self,
        client: httpx.AsyncClient,
        pipeline_and_repos,
    ) -> None:
        """Invoice already approved → pipeline exits early without processing."""
        pipeline, invoice_repo, line_item_repo, job_repo = pipeline_and_repos

        # Override: invoice is already approved
        approved_invoice = _make_invoice(status="approved")
        invoice_repo.get_by_id.return_value = approved_invoice

        envelope = _make_envelope({
            "invoice_id": "inv-e2e-001",
            "org_id": "org-e2e-001",
        })

        response = await client.post("/process", json=envelope)

        assert response.status_code == 200
        # Lock should NOT be acquired
        job_repo.acquire_lock.assert_not_called()
        # No status updates
        invoice_repo.update_status.assert_not_called()

    @pytest.mark.asyncio
    async def test_lock_not_acquired_skips_processing(
        self,
        client: httpx.AsyncClient,
        pipeline_and_repos,
    ) -> None:
        """Another worker already processing → skips."""
        pipeline, invoice_repo, line_item_repo, job_repo = pipeline_and_repos

        job_repo.acquire_lock.return_value = None  # lock not acquired

        envelope = _make_envelope({
            "invoice_id": "inv-e2e-001",
            "org_id": "org-e2e-001",
        })

        response = await client.post("/process", json=envelope)

        assert response.status_code == 200
        invoice_repo.update_status.assert_not_called()

    @pytest.mark.asyncio
    @patch("src.pipeline.steps.rotate_pdf.auto_rotate", return_value=(b"fake-pdf", False))
    async def test_validation_with_empty_line_items_completes_normally(
        self,
        mock_auto_rotate,
        client: httpx.AsyncClient,
        pipeline_and_repos,
    ) -> None:
        """Validation warnings (e.g. empty line items) do NOT halt the pipeline."""
        pipeline, invoice_repo, line_item_repo, job_repo = pipeline_and_repos

        # Return no line items → validation warns but continues
        line_item_repo.get_by_invoice_id.return_value = []

        envelope = _make_envelope({
            "invoice_id": "inv-e2e-001",
            "org_id": "org-e2e-001",
        })

        response = await client.post("/process", json=envelope)

        assert response.status_code == 200

        # Pipeline completes normally — final status is ready_for_review, no error
        status_calls = invoice_repo.update_status.call_args_list
        final_status_call = status_calls[-1]
        assert final_status_call.args[1] == InvoiceStatus.ready_for_review
        assert final_status_call.kwargs.get("error_message") is None

    @pytest.mark.asyncio
    @patch("src.pipeline.steps.rotate_pdf.auto_rotate", return_value=(b"fake-pdf", False))
    async def test_retryable_error_returns_500(
        self,
        mock_auto_rotate,
        client: httpx.AsyncClient,
        pipeline_and_repos,
        mock_ocr_provider,
    ) -> None:
        """Provider error during OCR → returns 500 so Pub/Sub retries."""
        from src.domain.exceptions import ProviderError

        pipeline, invoice_repo, line_item_repo, job_repo = pipeline_and_repos

        # OCR provider raises a retryable error
        mock_ocr_provider.extract_text.side_effect = ProviderError("Vision API timeout")

        envelope = _make_envelope({
            "invoice_id": "inv-e2e-001",
            "org_id": "org-e2e-001",
        })

        response = await client.post("/process", json=envelope)

        # ProviderError is a RetryableError → returns 500
        assert response.status_code == 500

        # Job should be marked failed
        job_repo.fail.assert_called_once()

    @pytest.mark.asyncio
    async def test_missing_invoice_returns_200_permanent(
        self,
        client: httpx.AsyncClient,
        pipeline_and_repos,
    ) -> None:
        """Invoice not found in DB → PermanentError → returns 200 (ack)."""
        pipeline, invoice_repo, line_item_repo, job_repo = pipeline_and_repos

        invoice_repo.get_by_id.return_value = None  # not found

        envelope = _make_envelope({
            "invoice_id": "inv-missing",
            "org_id": "org-e2e-001",
        })

        response = await client.post("/process", json=envelope)

        assert response.status_code == 200  # acked, won't retry

    @pytest.mark.asyncio
    @patch("src.pipeline.steps.rotate_pdf.auto_rotate", return_value=(b"rotated-pdf", True))
    async def test_pdf_rotation_keeps_original_in_gcs(
        self,
        mock_auto_rotate,
        client: httpx.AsyncClient,
        pipeline_and_repos,
        mock_storage,
    ) -> None:
        """PDF that needs rotation → corrected in-memory only, GCS untouched."""
        pipeline, invoice_repo, line_item_repo, job_repo = pipeline_and_repos

        envelope = _make_envelope({
            "invoice_id": "inv-e2e-001",
            "org_id": "org-e2e-001",
        })

        response = await client.post("/process", json=envelope)

        assert response.status_code == 200

        # Original file in GCS is never overwritten
        mock_storage.upload.assert_not_called()

        # Verify metadata was persisted with was_rotated=True
        invoice_repo.update_metadata.assert_any_call(
            "inv-e2e-001", {"rotation_checked": True, "was_rotated": True}
        )

    @pytest.mark.asyncio
    @patch("src.pipeline.steps.rotate_pdf.auto_rotate", return_value=(b"fake-pdf", False))
    async def test_idempotent_skips_completed_steps(
        self,
        mock_auto_rotate,
        client: httpx.AsyncClient,
        pipeline_and_repos,
        mock_storage,
        mock_ocr_provider,
    ) -> None:
        """Invoice with rotation+OCR already done → skips those steps."""
        pipeline, invoice_repo, line_item_repo, job_repo = pipeline_and_repos

        # Override: invoice already has rotation checked and raw_text
        partially_done = _make_invoice()
        partially_done.metadata = {"rotation_checked": True, "was_rotated": False}
        partially_done.raw_text = "Previously OCR'd text"
        invoice_repo.get_by_id.return_value = partially_done

        envelope = _make_envelope({
            "invoice_id": "inv-e2e-001",
            "org_id": "org-e2e-001",
        })

        response = await client.post("/process", json=envelope)

        assert response.status_code == 200

        # Rotate step should be skipped (no download)
        mock_auto_rotate.assert_not_called()

        # OCR step should be skipped
        mock_ocr_provider.extract_text.assert_not_called()

        # But extract, validate, classify should still run
        stage_calls = invoice_repo.update_processing_stage.call_args_list
        stages = [call.args[1] for call in stage_calls]
        assert "extraction" in stages
        assert "validation" in stages
        assert "classification" in stages
        assert "rotate_pdf" not in stages
        assert "ocr" not in stages


class TestHealthEndpointE2E:
    @pytest.mark.asyncio
    async def test_health_returns_ok(self, client: httpx.AsyncClient) -> None:
        response = await client.get("/health")
        assert response.status_code == 200
        assert response.json() == {"status": "ok"}


class TestPipelineStageNames:
    """Guard against DB CHECK constraint violations.

    The invoices.processing_stage column has a CHECK constraint that only
    allows a fixed set of values (see migration 0015).  If a new step is
    added with a stage_name not in that set, the pipeline will crash at
    runtime even though all unit tests pass (because repos are mocked).
    """

    # Must match the CHECK constraint in the latest migration.
    ALLOWED_STAGES = frozenset({
        "rotate_pdf",
        "ocr",
        "extraction",
        "verification",
        "duplicate_check",
        "validation",
        "repair_pricing",
        "classification",
    })

    def test_all_step_stage_names_are_in_db_constraint(self) -> None:
        """Every pipeline step's stage_name must be in the DB allowlist."""
        from src.pipeline.steps.classify import ClassifyStep
        from src.pipeline.steps.duplicate_check import DuplicateCheckStep
        from src.pipeline.steps.extract import ExtractStep
        from src.pipeline.steps.ocr import OcrStep
        from src.pipeline.steps.repair_pricing import RepairPricingStep
        from src.pipeline.steps.rotate_pdf import RotatePdfStep
        from src.pipeline.steps.validate import ValidateStep
        from src.pipeline.steps.verify_document import VerifyDocumentStep

        step_classes = [
            RotatePdfStep,
            OcrStep,
            ExtractStep,
            VerifyDocumentStep,
            DuplicateCheckStep,
            ValidateStep,
            RepairPricingStep,
            ClassifyStep,
        ]

        for step_cls in step_classes:
            assert step_cls.stage_name in self.ALLOWED_STAGES, (
                f"{step_cls.__name__}.stage_name = {step_cls.stage_name!r} "
                f"is not in the DB CHECK constraint. "
                f"Add it to migration 0015 and update this test."
            )
