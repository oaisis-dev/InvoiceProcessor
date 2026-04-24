"""Invoice segmentation — identifies distinct invoices inside a single PDF.

A single uploaded PDF can contain one or more invoices (e.g. a batch of
scanned paper receipts, or an email attachment that bundled several bills).
We give Gemini the per-page text and ask it to return page ranges per
distinct invoice. The rest of the pipeline then runs the normal extraction
once per segment.

Single-invoice documents simply return one segment spanning all pages, so
this step is additive and safe to always run.
"""

from __future__ import annotations

import asyncio
import json
import logging

from google import genai
from google.genai import types as genai_types
from pydantic import BaseModel, Field

from src.core.request_context import RequestContext
from src.extraction.engine import _clean_schema_for_gemini
from src.parsing.models import ParseResult

logger = logging.getLogger(__name__)


class InvoiceSegment(BaseModel):
    start_page: int
    end_page: int


class SegmentationResult(BaseModel):
    segments: list[InvoiceSegment] = Field(default_factory=list)


_SEGMENTATION_PROMPT = """You are analyzing a multi-page document that may
contain one or more distinct invoices. Each invoice typically has its own
invoice number, date, vendor/seller, line items, and total amount. Invoices
usually start with header information (invoice number, date) and end with a
total amount.

Your task: identify the page range for each distinct invoice.

Rules:
- Pages are 1-indexed and contiguous within a segment.
- Segments must not overlap.
- Every page in the document must belong to exactly one segment.
- If the document contains only one invoice, return a single segment
  covering every page.
- If a page is not clearly part of any invoice (cover sheet, blank page),
  merge it into the nearest adjacent invoice segment.

Total pages in document: {page_count}

Per-page content (truncated):
{pages_text}

Return JSON of the shape:
{{"segments": [{{"start_page": <int>, "end_page": <int>}}, ...]}}"""


_MAX_PAGE_CHARS = 2000  # truncate each page's text to keep the prompt small


def _build_pages_text(parse_result: ParseResult) -> str:
    """Group element text by page number and truncate each page."""
    pages: dict[int, list[str]] = {}
    for el in parse_result.elements:
        page = int(el.get("page") or 0) or 1
        text = (el.get("text") or "").strip()
        if not text:
            continue
        pages.setdefault(page, []).append(text)

    parts: list[str] = []
    for page in sorted(pages.keys()):
        joined = "\n".join(pages[page])[:_MAX_PAGE_CHARS]
        parts.append(f"=== PAGE {page} ===\n{joined}")
    return "\n\n".join(parts) if parts else ""


class InvoiceSegmenter:
    """Uses Gemini to detect invoice boundaries in a multi-page document."""

    def __init__(
        self,
        client: genai.Client,
        model_id: str,
        timeout: float = 30.0,
        temperature: float = 0.1,
    ) -> None:
        self._client = client
        self._model_id = model_id
        self._timeout = timeout
        self._temperature = temperature

    async def segment(self, parse_result: ParseResult) -> list[InvoiceSegment]:
        """Return page ranges per distinct invoice.

        Falls back to a single whole-document segment on any failure, so the
        extraction pipeline always has at least one segment to work with.
        """
        page_count = max(parse_result.page_count, 1)

        # Single-page documents are unambiguous.
        if page_count == 1:
            logger.info("[segmentation] single-page document, skipping Gemini call")
            return [InvoiceSegment(start_page=1, end_page=1)]

        pages_text = _build_pages_text(parse_result)
        if not pages_text:
            logger.warning(
                "[segmentation] no per-page text from parser, "
                "falling back to whole document (1-%d)",
                page_count,
            )
            return [InvoiceSegment(start_page=1, end_page=page_count)]

        prompt = _SEGMENTATION_PROMPT.format(
            page_count=page_count,
            pages_text=pages_text,
        )
        logger.info(
            "[segmentation] calling Gemini | page_count=%d | prompt_chars=%d",
            page_count,
            len(prompt),
        )

        try:
            response = await asyncio.wait_for(
                self._client.aio.models.generate_content(
                    model=self._model_id,
                    contents=prompt,
                    config=genai_types.GenerateContentConfig(
                        response_mime_type="application/json",
                        # Pydantic v2 emits $defs for nested models (e.g.
                        # segments: list[InvoiceSegment]), which Gemini
                        # rejects with "Unknown field for Schema: $defs".
                        # Same cleaner used by the main extraction path.
                        response_schema=_clean_schema_for_gemini(
                            SegmentationResult.model_json_schema()
                        ),
                        max_output_tokens=1024,
                        temperature=self._temperature,
                    ),
                ),
                timeout=self._timeout,
            )
            raw = response.text
            logger.info("[segmentation] gemini raw response: %s", raw)
            if not raw:
                raise ValueError("segmentation returned empty body")
            data = json.loads(raw)
            parsed = SegmentationResult.model_validate(data)
            logger.info(
                "[segmentation] gemini returned %d segment(s): %s",
                len(parsed.segments),
                [(s.start_page, s.end_page) for s in parsed.segments],
            )
        except TimeoutError:
            logger.warning("[segmentation] timed out after %.0fs", self._timeout)
            RequestContext.bind(error={
                "type": "TimeoutError",
                "message": f"Segmentation timed out after {self._timeout:.0f}s",
                "code": "SEGMENTATION_TIMEOUT",
            })
            return [InvoiceSegment(start_page=1, end_page=page_count)]
        except Exception as exc:
            logger.error("[segmentation] failed: %s", exc)
            RequestContext.bind(error={
                "type": type(exc).__name__,
                "message": str(exc)[:200],
                "code": "SEGMENTATION_FAILED",
            })
            return [InvoiceSegment(start_page=1, end_page=page_count)]

        segments = _sanitize_segments(parsed.segments, page_count)
        if [(s.start_page, s.end_page) for s in segments] != [
            (s.start_page, s.end_page) for s in parsed.segments
        ]:
            logger.info(
                "[segmentation] sanitizer adjusted ranges: %s -> %s",
                [(s.start_page, s.end_page) for s in parsed.segments],
                [(s.start_page, s.end_page) for s in segments],
            )
        logger.info(
            "[segmentation] FINAL: %d segment(s) across %d pages: %s",
            len(segments),
            page_count,
            [(s.start_page, s.end_page) for s in segments],
        )
        return segments


def _sanitize_segments(
    segments: list[InvoiceSegment],
    page_count: int,
) -> list[InvoiceSegment]:
    """Clamp, dedupe-overlap, and guarantee coverage of all pages.

    Any malformed output from Gemini gracefully degrades to a single segment
    spanning the whole document.
    """
    if not segments:
        return [InvoiceSegment(start_page=1, end_page=page_count)]

    # Clamp and filter invalid ranges
    clean: list[InvoiceSegment] = []
    for seg in segments:
        start = max(1, min(seg.start_page, page_count))
        end = max(start, min(seg.end_page, page_count))
        clean.append(InvoiceSegment(start_page=start, end_page=end))

    clean.sort(key=lambda s: (s.start_page, s.end_page))

    # Remove overlaps by keeping the first segment and nudging later ones
    merged: list[InvoiceSegment] = []
    last_end = 0
    for seg in clean:
        start = max(seg.start_page, last_end + 1)
        if start > page_count:
            continue
        end = max(seg.end_page, start)
        merged.append(InvoiceSegment(start_page=start, end_page=end))
        last_end = end

    if not merged:
        return [InvoiceSegment(start_page=1, end_page=page_count)]

    # Extend final segment to cover trailing pages
    if merged[-1].end_page < page_count:
        merged[-1] = InvoiceSegment(
            start_page=merged[-1].start_page,
            end_page=page_count,
        )

    return merged


def filter_parse_result(
    parse_result: ParseResult,
    segment: InvoiceSegment,
) -> ParseResult:
    """Return a ParseResult containing only the pages in the given segment.

    Preserves `is_text_based` and per-page texts from the source — without
    this, the new ParseResult defaults `is_text_based=False` and every
    segmented extraction routes to the multimodal Gemini path even when a
    digital text layer is available.
    """
    start, end = segment.start_page, segment.end_page

    def in_range(page: int) -> bool:
        return start <= page <= end

    filtered_elements = [
        el for el in parse_result.elements if in_range(int(el.get("page") or 0) or 1)
    ]
    filtered_tables = [t for t in parse_result.tables if in_range(t.page)]
    filtered_text = "\n".join(
        el.get("text", "") for el in filtered_elements if el.get("text")
    )

    # Per-page text slice: page_texts is 0-indexed on the original PDF;
    # segment.start_page / end_page are 1-indexed.
    source_page_texts = parse_result.page_texts or []
    filtered_page_texts = (
        source_page_texts[start - 1 : end]
        if source_page_texts
        else []
    )

    return ParseResult(
        raw_text=filtered_text,
        tables=filtered_tables,
        page_count=end - start + 1,
        elements=filtered_elements,
        is_text_based=parse_result.is_text_based,
        page_texts=filtered_page_texts,
    )
