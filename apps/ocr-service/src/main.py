"""FastAPI application — OCR service entry point.

Exposes:
- POST /parse-and-extract — parse a PDF and extract structured invoice data
- GET /health — health check for Cloud Run
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request, Response

from src.adapters.llm_providers import configure_gemini, get_model
from src.adapters.storage import StorageClient
from src.core.config import get_settings
from src.core.logging_config import configure_logging, get_handler
from src.core.request_context import RequestContext
from src.core.tail_sampling import TailSampler
from src.extraction.engine import ExtractionEngine
from src.extraction.models import (
    CanonicalExtraction,
    ExtractionRequest,
    ExtractionResponse,
    LineItemResult,
    OrgContext,
    PageRange,
    PerInvoiceResult,
    RawExtraction,
    to_canonical_extraction,
    to_line_item_results,
    to_raw_extraction,
)
from src.extraction.segmentation import InvoiceSegmenter, filter_parse_result
from src.parsing.llamaparse_parser import LlamaParseParser
from src.parsing.unstructured_parser import UnstructuredParser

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
    application.state.segmenter = InvoiceSegmenter(
        model=get_model("pro"),
        timeout=settings.timeout_llm,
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

    # 3. Segment into distinct invoices (single-invoice PDFs → one segment)
    segmenter: InvoiceSegmenter = request.app.state.segmenter
    segments = await segmenter.segment(parse_result)

    RequestContext.bind(segment_count=len(segments))

    # 4. Run extraction per segment (in parallel across segments)
    org_ctx = body.org_context or OrgContext()
    extraction_results = await asyncio.gather(*[
        engine.extract(
            parse_result=filter_parse_result(parse_result, seg),
            org_context=org_ctx,
            max_passes=body.max_passes,
            field_specs=body.canonical_fields,
        )
        for seg in segments
    ])

    per_invoice: list[PerInvoiceResult] = []
    for seg, res in zip(segments, extraction_results, strict=True):
        pages = PageRange(start=seg.start_page, end=seg.end_page)
        if res.dynamic_result is not None:
            # Phase 5b — dynamic-schema path. Dynamic model already shaped as
            # PerInvoiceResult body; validate straight in (extra='allow' on the
            # static CanonicalExtractionDetails + LineItemCanonical accepts any
            # caller-driven field_keys).
            dyn = res.dynamic_result
            per_invoice.append(
                PerInvoiceResult(
                    raw_extraction=RawExtraction.model_validate(
                        dyn.get("raw_extraction", {})
                    ),
                    canonical_extraction=CanonicalExtraction.model_validate(
                        dyn.get("canonical_extraction", {})
                    ),
                    line_items=[
                        LineItemResult.model_validate(li)
                        for li in dyn.get("line_items", [])
                    ],
                    quality=res.quality,
                    pages=pages,
                )
            )
        else:
            # Hardcoded-schema path — transform InvoiceExtraction → new shapes.
            per_invoice.append(
                PerInvoiceResult(
                    raw_extraction=to_raw_extraction(res.data),
                    canonical_extraction=to_canonical_extraction(res.data),
                    line_items=to_line_item_results(res.data),
                    quality=res.quality,
                    pages=pages,
                )
            )

    RequestContext.bind(
        passes_used=extraction_results[0].quality.passes_used,
        quality_score=extraction_results[0].quality.score,
    )

    elapsed_ms = int((time.monotonic() - start) * 1000)

    return ExtractionResponse(
        invoices=per_invoice,
        parsing={
            "strategy_used": body.strategy,
            "page_count": parse_result.page_count,
            "tables_found": len(parse_result.tables),
            "segment_count": len(per_invoice),
        },
        processing_time_ms=elapsed_ms,
    )
