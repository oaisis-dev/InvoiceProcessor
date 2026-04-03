"""FastAPI application — OCR service entry point.

Exposes:
- POST /parse-and-extract — parse a PDF and extract structured invoice data
- GET /health — health check for Cloud Run
"""

from __future__ import annotations

import logging
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request, Response

from src.adapters.llm_providers import configure_gemini, get_model
from src.adapters.storage import StorageClient
from src.config import get_settings
from src.extraction.engine import ExtractionEngine
from src.extraction.models import ExtractionRequest, ExtractionResponse, OrgContext
from src.logging_config import configure_logging, get_handler
from src.parsing.llamaparse_parser import LlamaParseParser
from src.parsing.unstructured_parser import UnstructuredParser
from src.request_context import RequestContext
from src.tail_sampling import TailSampler

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(application: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()

    configure_logging(
        level=settings.log_level,
        service_name=settings.service_name,
        service_version=settings.service_version,
        environment=settings.environment,
        region=settings.region,
    )

    if not settings.gemini_api_key:
        raise RuntimeError("OCR_GEMINI_API_KEY is required")

    configure_gemini(settings.gemini_api_key)

    application.state.storage = StorageClient(
        url=settings.supabase_url,
        key=settings.supabase_service_key,
        bucket=settings.supabase_bucket_name,
    )
    application.state.fast_parser = UnstructuredParser(timeout=settings.timeout_parsing)
    application.state.ai_parser = LlamaParseParser(
        api_key=settings.llama_cloud_api_key,
        timeout=settings.timeout_parsing,
    )
    application.state.engine = ExtractionEngine(
        primary_model=get_model("pro"),
        fallback_model=get_model("pro"),
        quality_threshold=settings.quality_threshold,
        max_passes=settings.max_passes,
        timeout_llm=settings.timeout_llm,
    )
    application.state.sampler = TailSampler(
        slow_threshold_ms=settings.slow_request_threshold_ms,
        vip_user_ids=settings.vip_user_id_set,
        base_rate=settings.sample_rate,
    )

    logger.info("OCR service started")
    yield


app = FastAPI(title="OCR Service", version="0.1.0", lifespan=lifespan)


@app.middleware("http")
async def structured_logging_middleware(request: Request, call_next) -> Response:  # type: ignore[no-untyped-def]
    """Initialize request context, run request, then apply tail sampling."""
    ctx = RequestContext.init(
        method=request.method,
        endpoint=request.url.path,
        trace_id=request.headers.get("x-trace-id"),
        session_id=request.headers.get("x-session-id"),
    )

    start = time.monotonic()

    try:
        response = await call_next(request)
        ctx.status_code = response.status_code
    except Exception:
        ctx.status_code = 500
        raise
    finally:
        ctx.duration_ms = int((time.monotonic() - start) * 1000)

        handler = get_handler()
        sampler: TailSampler = getattr(request.app.state, "sampler", None)  # type: ignore[assignment]

        if handler and sampler:
            if sampler.should_keep(ctx):
                handler.flush_request(ctx)
            else:
                handler.drop_request(ctx)
        elif handler:
            handler.flush_request(ctx)

    response.headers["x-request-id"] = ctx.request_id
    return response


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/parse-and-extract")
async def parse_and_extract(request: Request, body: ExtractionRequest) -> ExtractionResponse:
    """Parse a PDF from Supabase Storage and extract structured invoice data."""
    start = time.monotonic()

    # Bind request-level context
    RequestContext.bind(
        file_path=body.file_path,
        strategy=body.strategy,
        user_id=body.user_id,
    )

    storage: StorageClient = request.app.state.storage
    engine: ExtractionEngine = request.app.state.engine

    # 1. Download PDF from Supabase Storage
    try:
        pdf_bytes = storage.download(body.file_path)
    except Exception as exc:
        RequestContext.bind(error={
            "type": type(exc).__name__,
            "message": str(exc),
            "code": "DOWNLOAD_FAILED",
        })
        logger.error("Failed to download %s: %s", body.file_path, exc)
        raise HTTPException(status_code=400, detail=f"Failed to download PDF: {exc}")

    # 2. Parse — fast uses local Unstructured, hi_res/ocr_only use LlamaParse
    if body.strategy == "fast":
        parse_result = request.app.state.fast_parser.parse(pdf_bytes, strategy="fast")
    else:
        parse_result = await request.app.state.ai_parser.parse(
            pdf_bytes, strategy=body.strategy,
        )

    RequestContext.bind(
        page_count=parse_result.page_count,
        tables_found=len(parse_result.tables),
        elements_parsed=len(parse_result.elements),
    )

    # 3. Extract with multi-pass engine
    extraction_result = await engine.extract(
        parse_result=parse_result,
        org_context=body.org_context or OrgContext(),
        max_passes=body.max_passes,
    )

    RequestContext.bind(
        passes_used=extraction_result.quality.passes_used,
        quality_score=extraction_result.quality.score,
    )

    elapsed_ms = int((time.monotonic() - start) * 1000)

    return ExtractionResponse(
        extraction=extraction_result.data,
        quality=extraction_result.quality,
        parsing={
            "strategy_used": body.strategy,
            "page_count": parse_result.page_count,
            "tables_found": len(parse_result.tables),
        },
        processing_time_ms=elapsed_ms,
    )
