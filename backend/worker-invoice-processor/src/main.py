"""FastAPI application — processing worker entry point.

Exposes:
- POST /process — Pub/Sub push endpoint (one invoice per request)
- GET /health — health check for Cloud Run
"""

from __future__ import annotations

import base64
import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, Request, Response
from notifications.publisher import PubSubNotificationPublisher
from notifications.repositories.activity_event_repo import ActivityEventRepository
from shared.db import SupabaseClientManager
from shared.repositories.format_options_repo import FormatOptionsRepository
from shared.repositories.invoice_repo import InvoiceRepository
from shared.repositories.line_item_repo import LineItemRepository
from shared.repositories.org_canonical_field_repo import OrgCanonicalFieldRepository
from shared.repositories.org_category_recommendation_repo import (
    OrgCategoryRecommendationRepository,
)
from shared.repositories.org_category_repo import OrgCategoryRepository
from shared.repositories.org_category_rule_repo import OrgCategoryRuleRepository
from shared.repositories.org_normalization_settings_repo import (
    OrgNormalizationSettingsRepository,
)
from shared.repositories.org_term_mapping_repo import OrgTermMappingRepository
from shared.repositories.org_term_recommendation_repo import OrgTermRecommendationRepository
from shared.repositories.processing_job_repo import ProcessingJobRepository
from shared.repositories.system_canonical_field_repo import SystemCanonicalFieldRepository
from shared.repositories.system_category_repo import SystemCategoryRepository
from shared.repositories.system_category_rule_repo import SystemCategoryRuleRepository
from shared.repositories.system_normalization_settings_repo import (
    SystemNormalizationSettingsRepository,
)
from shared.repositories.system_term_mapping_repo import SystemTermMappingRepository
from shared.services.org_recommendation_service import OrgRecommendationService

from src.adapters.cascading_extractor import CascadingLlmExtractor
from src.adapters.gcs_storage import GcsFileStorage
from src.adapters.gemini_llm import GeminiLlmClassifier, GeminiLlmExtractor
from src.adapters.pymupdf_parser import PyMuPdfDocumentParser
from src.config import get_settings
from src.domain.exceptions import PermanentError, RetryableError
from src.pipeline.orchestrator import InvoicePipeline
from src.pipeline.steps.classify import ClassifyStep
from src.pipeline.steps.duplicate_check import DuplicateCheckStep
from src.pipeline.steps.normalize import NormalizeStep
from src.pipeline.steps.rotate_pdf import RotatePdfStep
from src.pipeline.steps.smart_extract import SmartExtractStep
from src.pipeline.steps.validate import ValidateStep
from src.pipeline.steps.verify_document import VerifyDocumentStep
from src.utils.logging import get_logger, setup_logging

logger = get_logger(__name__)

@asynccontextmanager
async def lifespan(application: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    setup_logging(settings.log_level)
    application.state.pipeline = _build_pipeline(settings)
    logger.info("Processing worker started")
    yield


app = FastAPI(title="Invoice Processing Worker", version="0.1.0", lifespan=lifespan)


def _build_pipeline(settings: Any) -> InvoicePipeline:
    """Wire up all dependencies and return the configured pipeline."""
    db = SupabaseClientManager(
        settings.supabase_url,
        settings.supabase_secret_key,
        timeout=settings.timeout_supabase,
    )

    # Repositories
    invoice_repo = InvoiceRepository(db)
    line_item_repo = LineItemRepository(db)
    job_repo = ProcessingJobRepository(db)
    field_repo = OrgCanonicalFieldRepository(db)
    mapping_repo = OrgTermMappingRepository(db)
    category_repo = OrgCategoryRepository(db)
    rule_repo = OrgCategoryRuleRepository(db)
    norm_settings_repo = OrgNormalizationSettingsRepository(db)

    # Recommendation repos + service (for surfacing unresolved labels/categories)
    term_rec_repo = OrgTermRecommendationRepository(db)
    cat_rec_repo = OrgCategoryRecommendationRepository(db)
    recommendation_svc = OrgRecommendationService(term_rec_repo, cat_rec_repo)

    # System repos (for NormalizeStep runtime fallback)
    sys_field_repo = SystemCanonicalFieldRepository(db)
    sys_mapping_repo = SystemTermMappingRepository(db)
    sys_category_repo = SystemCategoryRepository(db)
    sys_rule_repo = SystemCategoryRuleRepository(db)
    sys_settings_repo = SystemNormalizationSettingsRepository(db)
    format_options_repo = FormatOptionsRepository(db)

    # Adapters
    storage = GcsFileStorage(
        settings.gcs_bucket_name,
        settings.gcp_project_id,
        timeout=settings.timeout_gcs,
        max_retries=settings.adapter_max_retries,
    )
    document_parser = PyMuPdfDocumentParser()
    primary_extractor = GeminiLlmExtractor(
        api_key=settings.gemini_api_key,
        test_mode=settings.invoice_test_mode,
        model_name=settings.gemini_model,
        timeout=settings.timeout_gemini,
        max_retries=settings.adapter_max_retries,
    )
    fallback_extractor = GeminiLlmExtractor(
        api_key=settings.gemini_api_key,
        test_mode=settings.invoice_test_mode,
        model_name=settings.gemini_model_fallback,
        timeout=settings.timeout_gemini,
        max_retries=settings.adapter_max_retries,
    )
    cascading_extractor = CascadingLlmExtractor(
        primary=primary_extractor,
        fallback=fallback_extractor,
        primary_name=settings.gemini_model,
        fallback_name=settings.gemini_model_fallback,
    )
    classifier = GeminiLlmClassifier(
        api_key=settings.gemini_api_key,
        test_mode=settings.invoice_test_mode,
        model_name=settings.gemini_model,
        timeout=settings.timeout_gemini,
        max_retries=settings.adapter_max_retries,
    )
    # Pipeline steps (7-step smart extraction pipeline)
    steps = [
        RotatePdfStep(storage, invoice_repo),
        SmartExtractStep(
            cascading_extractor, document_parser, storage,
            invoice_repo, line_item_repo,
            quality_threshold=settings.extraction_quality_threshold,
        ),
        VerifyDocumentStep(invoice_repo),
        DuplicateCheckStep(invoice_repo),
        ValidateStep(invoice_repo, line_item_repo),
        ClassifyStep(classifier, line_item_repo),
        NormalizeStep(
            invoice_repo, line_item_repo,
            field_repo, mapping_repo, category_repo, rule_repo,
            norm_settings_repo,
            recommendation_service=recommendation_svc,
            sys_field_repo=sys_field_repo,
            sys_mapping_repo=sys_mapping_repo,
            sys_category_repo=sys_category_repo,
            sys_rule_repo=sys_rule_repo,
            sys_settings_repo=sys_settings_repo,
            format_options_repo=format_options_repo,
        ),
    ]

    # Notification deps (activity events + Pub/Sub publish)
    activity_event_repo = ActivityEventRepository(db)
    notification_publisher = PubSubNotificationPublisher(settings.gcp_project_id)

    return InvoicePipeline(
        steps,
        invoice_repo,
        job_repo,
        step_timeout=settings.timeout_step,
        stale_lock_minutes=settings.stale_lock_minutes,
        activity_event_repo=activity_event_repo,
        notification_publisher=notification_publisher,
    )


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/process")
async def process(request: Request) -> Response:
    """Handle Pub/Sub push messages.

    Pub/Sub delivers messages as HTTP POST with a JSON envelope:
    {
      "message": {
        "data": "<base64-encoded JSON>",
        "messageId": "...",
        "publishTime": "..."
      },
      "subscription": "..."
    }

    Returns 200 for permanent failures (acks the message).
    Returns 500 for transient failures (Pub/Sub retries).
    """
    try:
        envelope = await request.json()
        message_data = envelope.get("message", {}).get("data", "")

        if not message_data:
            logger.error("No message data in Pub/Sub envelope")
            return Response(status_code=200, content="No message data")

        decoded = base64.b64decode(message_data).decode("utf-8")
        payload = json.loads(decoded)

        invoice_id = payload.get("invoice_id")
        org_id = payload.get("org_id")
        attempt = payload.get("attempt", 1)

        if not invoice_id or not org_id:
            logger.error("Missing invoice_id or org_id in message: %s", payload)
            return Response(status_code=200, content="Invalid message")

        logger.info(
            "Processing invoice %s (org=%s, attempt=%d)",
            invoice_id,
            org_id,
            attempt,
        )

        pipeline: InvoicePipeline = request.app.state.pipeline
        await pipeline.process(invoice_id, org_id, attempt)

        return Response(status_code=200, content="OK")

    except RetryableError as exc:
        # Return 500 so Pub/Sub retries
        logger.error("Retryable error: %s", exc)
        return Response(status_code=500, content=str(exc))

    except PermanentError as exc:
        # Return 200 to ack and prevent infinite retry
        logger.error("Permanent error: %s", exc)
        return Response(status_code=200, content=str(exc))

    except Exception as exc:
        # Unexpected error — ack to prevent infinite retry
        logger.error("Unexpected error in /process: %s", exc, exc_info=True)
        return Response(status_code=200, content="Internal error")
