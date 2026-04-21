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
)
from src.extraction.segmentation import InvoiceSegmenter, filter_parse_result
from src.parsing.llamaparse_parser import LlamaParseParser
from src.parsing.pymupdf_parser import PyMuPdfParser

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
    application.state.fast_parser = PyMuPdfParser(timeout=settings.timeout_parsing)
    application.state.ai_parser = LlamaParseParser(
        api_key=settings.llama_cloud_api_key,
        timeout=settings.timeout_parsing,
    )
    application.state.engine = ExtractionEngine(
        model=get_model("pro"),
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

    # Phase 5b — the canonical-fields list is required. There's no longer a
    # hardcoded schema fallback; callers must send the merged system ∪ org spec
    # list so the engine can build a dynamic response_schema.
    if not body.canonical_fields:
        raise HTTPException(
            status_code=400,
            detail=(
                "canonical_fields is required: send the merged system ∪ org "
                "canonical-field spec list (with aliases) in the request body."
            ),
        )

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

    # 2. Parse — fast uses local Unstructured, hi_res/ocr_only use LlamaParse.
    #
    # If the `fast` strategy returns zero elements (image-only PDFs, scanned
    # docs, or a broken text layer that Unstructured can't parse), we must
    # NOT fall through to Gemini with an empty {text} placeholder — the LLM
    # will happily hallucinate a plausible invoice from the prompt's example
    # data and return confident-looking nonsense.
    #
    # Two-step defense:
    #   1. Auto-escalate fast → hi_res when LlamaParse is configured (cloud OCR
    #      handles the cases Unstructured can't).
    #   2. If both strategies (or fast alone, when no LlamaParse key) still
    #      return zero elements, raise 422 with a clear operator-facing error.
    if body.strategy == "fast":
        parse_result = request.app.state.fast_parser.parse(pdf_bytes, strategy="fast")
        if len(parse_result.elements) == 0:
            llama_configured = bool(get_settings().llama_cloud_api_key.strip())
            if llama_configured:
                logger.warning(
                    "fast parse returned 0 elements for %s; escalating to hi_res",
                    body.file_path,
                )
                parse_result = await request.app.state.ai_parser.parse(
                    pdf_bytes, strategy="hi_res",
                )
    else:
        parse_result = await request.app.state.ai_parser.parse(
            pdf_bytes, strategy=body.strategy,
        )

    RequestContext.bind(
        page_count=parse_result.page_count,
        tables_found=len(parse_result.tables),
        elements_parsed=len(parse_result.elements),
    )

    if len(parse_result.elements) == 0:
        raise HTTPException(
            status_code=422,
            detail=(
                "PDF yielded zero text elements. The document is likely "
                "image-based or scanned; configure OCR_LLAMA_CLOUD_API_KEY "
                "and re-upload, or retry with strategy='ocr_only'."
            ),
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
            field_specs=body.canonical_fields,
        )
        for seg in segments
    ])

    per_invoice: list[PerInvoiceResult] = []
    for seg, res in zip(segments, extraction_results, strict=True):
        pages = PageRange(start=seg.start_page, end=seg.end_page)
        # Dynamic model is already shaped as the PerInvoiceResult body
        # (extra='allow' on CanonicalExtractionDetails + LineItemCanonical
        # accepts any caller-driven field_keys). When Gemini fails,
        # dynamic_result is None and we emit empty shapes with quality.score=0.
        dyn = res.dynamic_result or {}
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
