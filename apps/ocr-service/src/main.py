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
    OrgContext,
    PageRange,
    PerInvoiceResult,
    RawExtraction,
)
from src.extraction.segmentation import InvoiceSegmenter, filter_parse_result
from src.parsing.pymupdf_parser import PyMuPdfParser

logger = logging.getLogger(__name__)


def _fold_label_pairs(value: object) -> dict[str, object]:
    """Fold the dynamic-schema raw-label list-of-pairs back into a dict.

    Gemini emits raw labels as `[{label: str, value: str|null}, ...]` (see
    `RawLabelEntry` — concrete schema that Gemini can populate). The stored
    shape is `{label: value}`, so we collapse the list here. Later pairs
    with the same label win (rare).

    Accepts either a list (the new shape) or a dict (back-compat) or None
    (no raw labels emitted).
    """
    if isinstance(value, dict):
        return value
    if not isinstance(value, list):
        return {}
    folded: dict[str, object] = {}
    for item in value:
        if not isinstance(item, dict):
            continue
        label = item.get("label")
        if not isinstance(label, str) or not label:
            continue
        folded[label] = item.get("value")
    return folded


def _fold_extra_fields_in_canonical(canonical_block: object) -> None:
    """Mutate the canonical block in place: convert every `extra_fields`
    from Gemini's list[{label, value}] shape back to a dict.

    Applies to `canonical.details.extra_fields` and every
    `canonical.line_items[i].extra_fields`. Safe to call on malformed
    input — does nothing when paths are missing or already dicts.
    """
    if not isinstance(canonical_block, dict):
        return

    details = canonical_block.get("details")
    if isinstance(details, dict) and "extra_fields" in details:
        details["extra_fields"] = _fold_label_pairs(details["extra_fields"])

    line_items = canonical_block.get("line_items")
    if isinstance(line_items, list):
        for li in line_items:
            if isinstance(li, dict) and "extra_fields" in li:
                li["extra_fields"] = _fold_label_pairs(li["extra_fields"])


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
    # Phase 4 — Unstructured + LlamaParse retired. PyMuPDF is the only
    # parser; image-only PDFs flow to the engine's multimodal path.
    application.state.fast_parser = PyMuPdfParser(timeout=settings.timeout_parsing)
    # Phase 6 — Pro primary, Flash as Pass 2 retry model. Flash is cheaper/
    # faster and gives an independent reasoning path when Pass 1 scores low.
    application.state.engine = ExtractionEngine(
        model=get_model("pro"),
        timeout_llm=settings.timeout_llm,
        pass2_model=get_model("flash"),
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
        response: Response = await call_next(request)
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

    # 2. Parse — PyMuPDF for every strategy (Phase 4). The `strategy`
    # request field is accepted for backward compatibility but no longer
    # routes to different parsers; image-only PDFs flow through the
    # engine's multimodal Gemini path (Phase 2). `hi_res` and `ocr_only`
    # were LlamaParse paths that were retired — Unstructured and
    # LlamaParse are no longer dependencies.
    parse_result = request.app.state.fast_parser.parse(
        pdf_bytes, strategy=body.strategy
    )

    RequestContext.bind(
        page_count=parse_result.page_count,
        tables_found=len(parse_result.tables),
        elements_parsed=len(parse_result.elements),
        is_text_based=parse_result.is_text_based,
    )

    # 3. Segment into distinct invoices (single-invoice PDFs → one segment)
    segmenter: InvoiceSegmenter = request.app.state.segmenter
    segments = await segmenter.segment(parse_result)

    RequestContext.bind(segment_count=len(segments))

    # 4. Run extraction per segment (in parallel across segments).
    #
    # Phase 2 — we pass the full `pdf_bytes` to each segment extract. The
    # engine routes to multimodal Gemini when the filtered ParseResult has
    # `is_text_based=False`, which on a multi-invoice PDF can differ per
    # segment (rare but possible: one segment has a text layer, the next
    # is a scan). For segments that carry text, Gemini still runs the
    # cheaper text-only path.
    #
    # Sending the entire PDF on every segment is intentionally conservative:
    # Gemini's multimodal API accepts the full document and ignores pages
    # outside the prompt's scope, and segment-level PDF splitting would need
    # a separate PyMuPDF pass per segment for marginal cost savings.
    org_ctx = body.org_context or OrgContext()
    extraction_results = await asyncio.gather(*[
        engine.extract(
            parse_result=filter_parse_result(parse_result, seg),
            org_context=org_ctx,
            field_specs=body.canonical_fields,
            pdf_bytes=pdf_bytes,
        )
        for seg in segments
    ])

    per_invoice: list[PerInvoiceResult] = []
    for seg, res in zip(segments, extraction_results, strict=True):
        pages = PageRange(start=seg.start_page, end=seg.end_page)
        # Dynamic model emits two top-level blocks: `raw` and `canonical`.
        # - `raw.details` + each `raw.line_items[i]` come back as
        #   list[{label, value}] (Gemini can't populate freeform-object
        #   schemas reliably — see RawLabelEntry). We fold each to a dict
        #   here so the worker contract is `dict` / `list[dict]`.
        # - `canonical` is already the right shape; model_validate passes it
        #   through (extra='allow' preserves org-custom field_keys).
        # On Gemini failure dynamic_result is None → emit empty blocks with
        # quality.score=0 so worker telemetry flags the degraded run.
        dyn = res.dynamic_result or {}
        raw_block = dyn.get("raw", {}) if isinstance(dyn, dict) else {}
        canonical_block = dyn.get("canonical", {}) if isinstance(dyn, dict) else {}

        raw_line_items = [
            _fold_label_pairs(li)
            for li in (raw_block.get("line_items") or [])
        ]

        # `extra_fields` in the dynamic model is a list[{label, value}] for the
        # same reason raw labels are (see RawLabelEntry docstring). Fold the
        # lists back into dicts before handing to the static CanonicalExtraction
        # shape the worker consumes — `extra_fields: dict[str, Any]` there.
        _fold_extra_fields_in_canonical(canonical_block)

        per_invoice.append(
            PerInvoiceResult(
                raw=RawExtraction(
                    details=_fold_label_pairs(raw_block.get("details")),
                    line_items=raw_line_items,
                ),
                canonical=CanonicalExtraction.model_validate(canonical_block),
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
