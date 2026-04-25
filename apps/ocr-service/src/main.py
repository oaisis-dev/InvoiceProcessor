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

from fastapi import FastAPI, File, HTTPException, Request, Response, UploadFile

from src.adapters.llm_providers import create_client, model_id
from src.adapters.storage import StorageClient
from src.core.config import get_settings
from src.core.logging_config import configure_logging, get_handler
from src.core.request_context import RequestContext
from src.core.tail_sampling import TailSampler
from src.extraction.default_fields import DEFAULT_CANONICAL_FIELDS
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
from src.parsing.llamaparse_parser import LlamaParseParser
from src.parsing.unstructured_parser import UnstructuredParser
from src.preprocessing import (
    DocxConversionError,
    convert_docx_bytes_to_pdf,
    is_docx_filename,
)

logger = logging.getLogger(__name__)


def _fold_label_pairs(value: object) -> dict[str, object]:
    """Fold the dynamic-schema raw-label list-of-pairs back into a dict.

    Gemini emits raw labels as `[{label: str, value: str|null}, ...]` (see
    `RawLabelEntry` — concrete schema that Gemini can populate). The stored
    shape is `{label: value}`, so we collapse the list here. Later pairs
    with the same label win (rare).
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
    from Gemini's list[{label, value}] shape back to a dict."""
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

    if not settings.gcp_project:
        raise RuntimeError("OCR_GCP_PROJECT is required")

    client = create_client(settings.gcp_project, settings.gcp_location)

    application.state.storage = StorageClient(
        url=settings.supabase_url,
        key=settings.supabase_service_key,
        bucket=settings.supabase_bucket_name,
    )
    # Two parsers: Unstructured for fast/local on digital PDFs, LlamaParse
    # for hi_res / ocr_only on complex or scanned documents. Image-only
    # PDFs whose text layer is empty after parsing still flow through the
    # engine's multimodal Gemini path — the parser doesn't need to be
    # swapped for that case.
    application.state.fast_parser = UnstructuredParser(timeout=settings.timeout_parsing)
    application.state.ai_parser = LlamaParseParser(
        api_key=settings.llama_cloud_api_key,
        timeout=settings.timeout_parsing,
    )
    # Model selection via env (OCR_EXTRACTION_MODEL / _SEGMENTATION_MODEL /
    # _PASS2_MODEL). Free-tier Gemini Pro is too rate-limited to complete
    # extraction in the 60s timeout — local dev should set these to "flash".
    application.state.engine = ExtractionEngine(
        client=client,
        model_id=model_id(settings.extraction_model),
        timeout_llm=settings.timeout_llm,
        pass2_model_id=model_id(settings.pass2_model),
        quality_threshold=settings.quality_threshold,
    )
    application.state.segmenter = InvoiceSegmenter(
        client=client,
        model_id=model_id(settings.segmentation_model),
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


@app.post("/convert/docx-to-pdf")
async def convert_docx_to_pdf_endpoint(
    file: UploadFile = File(...),  # noqa: B008 — FastAPI DI pattern
) -> Response:
    """Convert an uploaded .docx file to PDF bytes.

    Callers (worker-email, dashboard upload route) use this *before*
    storing the file so Supabase Storage only ever holds PDFs. Keeps
    every downstream consumer (PDF viewer, extraction pipeline) on a
    single canonical format.

    Returns the raw PDF bytes with `Content-Type: application/pdf`.
    Errors propagate as HTTP 400 with the LibreOffice stderr so the
    caller can log a meaningful cause.
    """
    filename = file.filename or "upload.docx"
    if not is_docx_filename(filename):
        raise HTTPException(
            status_code=400,
            detail=f"Expected a .docx filename, got '{filename}'",
        )

    try:
        docx_bytes = await file.read()
    except Exception as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Failed to read uploaded .docx payload: {exc}",
        ) from exc

    try:
        pdf_bytes = convert_docx_bytes_to_pdf(docx_bytes, filename)
    except DocxConversionError as exc:
        logger.error("docx_to_pdf.failed filename=%s error=%s", filename, exc)
        raise HTTPException(
            status_code=400,
            detail=f"Failed to convert .docx to PDF: {exc}",
        ) from exc

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": (
                f'attachment; filename="{filename.rsplit(".", 1)[0]}.pdf"'
            ),
        },
    )


@app.post("/parse-and-extract")
async def parse_and_extract(request: Request, body: ExtractionRequest) -> ExtractionResponse:
    """Parse a PDF from Supabase Storage and extract structured invoice data."""
    start = time.monotonic()

    RequestContext.bind(
        file_path=body.file_path,
        strategy=body.strategy,
        user_id=body.user_id,
    )

    storage: StorageClient = request.app.state.storage
    engine: ExtractionEngine = request.app.state.engine

    # Fall back to the baked-in default spec list when the caller didn't
    # send one. The worker (which always sends an explicit merged
    # system ∪ org list) skips this branch; it's for ad-hoc / test callers
    # that just want "extract common invoice fields from this PDF".
    field_specs = body.canonical_fields or DEFAULT_CANONICAL_FIELDS
    RequestContext.bind(used_default_canonical_fields=not body.canonical_fields)

    # 1. Download the uploaded file from Supabase Storage. Accepts .pdf and
    # .docx — other formats are rejected at the upload/email-worker layer.
    try:
        pdf_bytes = storage.download(body.file_path)
    except Exception as exc:
        RequestContext.bind(error={
            "type": type(exc).__name__,
            "message": str(exc),
            "code": "DOWNLOAD_FAILED",
        })
        logger.error("Failed to download %s: %s", body.file_path, exc)
        raise HTTPException(status_code=400, detail=f"Failed to download file: {exc}")

    # 1a. If this is a .docx upload, convert it to PDF in-memory so every
    # downstream step (parsing, segmentation, extraction) stays PDF-only.
    # Failure is fatal — we'd rather surface a clear error than run the rest
    # of the pipeline on an empty/zero-byte payload.
    if is_docx_filename(body.file_path):
        try:
            pdf_bytes = convert_docx_bytes_to_pdf(pdf_bytes, body.file_path)
            RequestContext.bind(source_format="docx", converted_to_pdf=True)
        except DocxConversionError as exc:
            RequestContext.bind(error={
                "type": type(exc).__name__,
                "message": str(exc),
                "code": "DOCX_CONVERSION_FAILED",
            })
            logger.error("docx_to_pdf.failed file=%s error=%s", body.file_path, exc)
            raise HTTPException(
                status_code=400,
                detail=f"Failed to convert .docx to PDF: {exc}",
            )

    # 2. Parse — fast uses Unstructured, hi_res / ocr_only use LlamaParse.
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
        is_text_based=parse_result.is_text_based,
    )

    # 3. Segment into distinct invoices (single-invoice PDFs → one segment).
    segmenter: InvoiceSegmenter = request.app.state.segmenter
    segments = await segmenter.segment(parse_result)

    RequestContext.bind(segment_count=len(segments))

    # 4. Run extraction per segment in parallel.
    #
    # Pass the full `pdf_bytes` to each segment extract. The engine routes
    # to multimodal Gemini when the filtered ParseResult has
    # `is_text_based=False`. Sending the entire PDF on every segment is
    # intentionally conservative — Gemini's multimodal API ignores pages
    # outside the prompt's scope, and a per-segment PDF split would need a
    # separate parser pass for marginal cost savings.
    org_ctx = body.org_context or OrgContext()
    extraction_results = await asyncio.gather(*[
        engine.extract(
            parse_result=filter_parse_result(parse_result, seg),
            org_context=org_ctx,
            field_specs=field_specs,
            pdf_bytes=pdf_bytes,
        )
        for seg in segments
    ])

    per_invoice: list[PerInvoiceResult] = []
    for seg, res in zip(segments, extraction_results, strict=True):
        pages = PageRange(start=seg.start_page, end=seg.end_page)
        # Dynamic model emits two top-level blocks: `raw` and `canonical`.
        # - raw.details + each raw.line_items[i] come back as
        #   list[{label, value}] (Gemini can't populate freeform-object
        #   schemas reliably — see RawLabelEntry). Fold each to a dict.
        # - canonical is already the right shape; model_validate passes it
        #   through (extra='allow' preserves org-custom field_keys).
        # On Gemini failure dynamic_result is None → emit empty blocks
        # with quality.score=0 so worker telemetry flags the degraded run.
        dyn = res.dynamic_result or {}
        raw_block = dyn.get("raw", {}) if isinstance(dyn, dict) else {}
        canonical_block = dyn.get("canonical", {}) if isinstance(dyn, dict) else {}

        raw_line_items = [
            _fold_label_pairs(li)
            for li in (raw_block.get("line_items") or [])
        ]

        # `extra_fields` in the dynamic model is a list[{label, value}] for
        # the same reason raw labels are. Fold the lists back into dicts
        # before handing to the static CanonicalExtraction shape the worker
        # consumes (extra_fields: dict[str, Any]).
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

    if extraction_results:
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
