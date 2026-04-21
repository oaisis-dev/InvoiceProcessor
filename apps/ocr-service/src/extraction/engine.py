"""Dynamic-schema extraction engine.

Phase 5b: the engine receives a `canonical_fields` spec list from the worker
on every call (system ∪ org canonical fields + aggregated aliases) and builds
a Pydantic response_schema per request. Single pass against Gemini — the LLM
is trusted to canonicalise values using full-PDF context (Shift D). No more
hardcoded InvoiceExtraction multi-pass flow, quality-driven retries, or
confidence-weighted merging; that machinery was deleted along with the
hardcoded schema.
"""

from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

import google.generativeai as genai
from pydantic import BaseModel

from src.core.request_context import RequestContext
from src.extraction.models import (
    CanonicalFieldSpec,
    ExtractionResult,
    OrgContext,
    QualityScore,
    build_canonical_extraction_model,
)
from src.parsing.unstructured_parser import ParseResult
from src.preprocessing.ocr_tesseract import (
    TesseractNotAvailableError,
    TesseractOcrProvider,
)
from src.preprocessing.pdf_utils import pdf_to_images
from src.prompts.factory import create_invoice_prompt

logger = logging.getLogger(__name__)


def _clean_schema_for_gemini(schema: dict) -> dict:
    """Remove fields that Gemini's API doesn't support (e.g. $defs, title).

    Phase 0a: also strips `additionalProperties` (emitted by Pydantic for
    `extra='allow'` classes and `dict[str, Any]` fields) — Gemini's response
    schema validator rejects it. Freeform dict fields become plain `{type: object}`.
    """
    defs = schema.pop("$defs", {})

    # Keys that Pydantic emits but Gemini rejects / ignores.
    _DROP_KEYS = {"title", "default", "additionalProperties"}

    def _resolve(obj: dict) -> dict:
        if "$ref" in obj:
            ref_name = obj["$ref"].split("/")[-1]
            resolved = defs.get(ref_name, {})
            return _resolve(resolved)
        # anyOf with null — Gemini doesn't support anyOf, pick the non-null type
        if "anyOf" in obj:
            for option in obj["anyOf"]:
                if option.get("type") != "null":
                    return _resolve(option) if isinstance(option, dict) else option
            return {"type": "string"}
        cleaned: dict = {}
        for key, value in obj.items():
            if key in _DROP_KEYS:
                continue
            if isinstance(value, dict):
                cleaned[key] = _resolve(value)
            elif isinstance(value, list):
                cleaned[key] = [_resolve(v) if isinstance(v, dict) else v for v in value]
            else:
                cleaned[key] = value
        return cleaned

    return _resolve(schema)


class ExtractionEngine:
    """Runs dynamic-schema extraction: build Pydantic model from canonical
    fields, call Gemini once, return the populated instance."""

    def __init__(
        self,
        model: genai.GenerativeModel,
        timeout_llm: float = 60.0,
    ) -> None:
        self._model = model
        self._timeout = timeout_llm
        # Phase 3 — Tesseract OCR fallback when Gemini is unavailable
        # (timeout, rate-limit, quota). Lazy-initialized; the Tesseract
        # binary itself is resolved at first call, so the service starts
        # fine even when the binary is missing.
        self._tesseract = TesseractOcrProvider()

    async def extract(
        self,
        parse_result: ParseResult,
        field_specs: list[CanonicalFieldSpec],
        pdf_bytes: bytes | None = None,
        org_context: OrgContext | None = None,
    ) -> ExtractionResult:
        """Run one Gemini call with a dynamic Pydantic schema built from
        `field_specs`. `dynamic_result` holds the dumped instance (already in
        `PerInvoiceResult` body shape minus quality/pages). Before returning,
        we apply a cheap deterministic math-consistency fix and compute a real
        quality score — the two safety nets kept from the old multi-pass
        engine. Gemini failure → `dynamic_result=None` + `quality.score=0` so
        worker telemetry flags the degraded run.

        Phase 2 — when `pdf_bytes` is supplied AND `parse_result.is_text_based`
        is False, route to the multimodal Gemini path so the model reads the
        PDF visually (image-only scans, flattened text-layer PDFs, etc.).
        Otherwise the text-only path is fine and cheaper. Callers that don't
        have the PDF bytes handy (tests, segmentation re-entry) get the
        text-only path unconditionally.
        """
        ctx = org_context or OrgContext()
        text = self._prepare_text(parse_result)

        dynamic_model = build_canonical_extraction_model(field_specs)
        prompt = create_invoice_prompt(
            company_name=ctx.company_name,
            field_specs=field_specs,
        )

        # Phase 2 routing — multimodal when the PDF has no text layer and
        # we actually have the bytes. The strategy_used tag surfaces in
        # request context for observability.
        use_multimodal = (
            pdf_bytes is not None
            and not parse_result.is_text_based
        )
        strategy_used = "multimodal" if use_multimodal else "text"
        RequestContext.bind(extraction_strategy=strategy_used)

        if use_multimodal:
            assert pdf_bytes is not None  # narrowed by `use_multimodal` above
            dynamic_instance = await self._call_gemini_multimodal(
                prompt, pdf_bytes, dynamic_model, enrichment_text=text or None,
            )
        else:
            dynamic_instance = await self._call_gemini_dynamic(
                prompt, text, dynamic_model,
            )

        # Phase 3 — on-error Tesseract fallback. Fires only when the
        # primary Gemini call above returned None (timeout, rate-limit, or
        # 5xx), AND we have the PDF bytes to rasterize, AND the Tesseract
        # binary is available. Raster → OCR text → text-path retry. Keeps
        # the service online during Gemini outages; doesn't touch the
        # happy path.
        if dynamic_instance is None and pdf_bytes is not None:
            dynamic_instance = await self._tesseract_fallback(
                prompt, pdf_bytes, dynamic_model,
            )
            if dynamic_instance is not None:
                strategy_used = f"{strategy_used}+tesseract_fallback"
                RequestContext.bind(extraction_strategy=strategy_used)

        if dynamic_instance is None:
            quality = QualityScore(
                score=0,
                passes_used=1,
                issues=["dynamic_extraction_failed"],
            )
            dynamic_result: dict[str, Any] | None = None
        else:
            dynamic_result = dynamic_instance.model_dump()
            _apply_math_consistency_fix(dynamic_result)
            quality = _score_dynamic_result(dynamic_result)

        logger.info(
            "Dynamic extraction: %d fields, success=%s, quality=%d, issues=%s",
            len(field_specs),
            dynamic_instance is not None,
            quality.score,
            quality.issues,
        )

        return ExtractionResult(quality=quality, dynamic_result=dynamic_result)

    def _prepare_text(self, parse_result: ParseResult) -> str:
        """Combine raw text with table HTML for richer LLM context."""
        parts = [parse_result.raw_text]
        for table in parse_result.tables:
            parts.append(f"\n[TABLE on page {table.page}]\n{table.html}")
        return "\n".join(parts)

    async def _call_gemini_dynamic(
        self,
        prompt_template: str,
        text: str,
        schema: type[BaseModel],
    ) -> BaseModel | None:
        """Call Gemini with a dynamic Pydantic schema as response_schema.
        On timeout / failure returns None (caller surfaces degraded quality)."""
        # Use str.replace rather than .format(): the prompt template contains
        # literal JSON examples like {"Invoice No.": "INV-001"} that .format
        # would parse as placeholders and crash on. The only real placeholder
        # we need to fill is {text}, so a targeted replace is safer.
        prompt = prompt_template.replace("{text}", text)
        try:
            response = await asyncio.wait_for(
                asyncio.to_thread(
                    self._model.generate_content,
                    prompt,
                    generation_config=genai.GenerationConfig(
                        response_mime_type="application/json",
                        response_schema=_clean_schema_for_gemini(
                            schema.model_json_schema()
                        ),
                        max_output_tokens=8192,
                    ),
                ),
                timeout=self._timeout,
            )
            raw = response.text
            logger.debug(
                "Dynamic Gemini raw response (%d chars): %s",
                len(raw),
                raw[:500],
            )
            data = json.loads(raw)
            return schema.model_validate(data)
        except TimeoutError:
            logger.warning(
                "Dynamic Gemini call timed out after %.0fs", self._timeout
            )
            RequestContext.bind(error={
                "type": "TimeoutError",
                "message": f"Gemini call timed out after {self._timeout:.0f}s",
                "code": "LLM_TIMEOUT",
            })
            return None
        except Exception as exc:
            logger.error("Dynamic Gemini extraction failed: %s", exc)
            RequestContext.bind(error={
                "type": type(exc).__name__,
                "message": str(exc)[:200],
                "code": "LLM_EXTRACTION_FAILED",
            })
            return None

    async def _call_gemini_multimodal(
        self,
        prompt_template: str,
        pdf_bytes: bytes,
        schema: type[BaseModel],
        enrichment_text: str | None = None,
    ) -> BaseModel | None:
        """Call Gemini with the PDF as a multimodal input — the model reads
        the document natively, handling scans and image-only text layers that
        the text path can't extract. Restores the capability lost during the
        monolithic-worker → OCR-service migration.

        `enrichment_text` (optional) — when the PDF had at least some text
        layer, pass it alongside the PDF so Gemini benefits from both views.
        For pure image scans it's None and Gemini works from pixels alone.

        Returns None on timeout / failure, matching the text-path contract.
        """
        # The {text} placeholder in the prompt template is irrelevant here —
        # the PDF itself is the content. Swap in a short hint describing what
        # to do so the prompt doesn't read as an incomplete template to the
        # LLM.
        if enrichment_text:
            prompt = prompt_template.replace(
                "{text}",
                (
                    "The attached PDF is the primary source. Additional text "
                    "extracted by a local parser is included below for "
                    "reference, but trust the PDF when they disagree:\n\n"
                    f"{enrichment_text}"
                ),
            )
        else:
            prompt = prompt_template.replace(
                "{text}",
                (
                    "The attached PDF is the only source — no text extraction "
                    "was possible upstream (image-only / scanned document). "
                    "Read the PDF directly and extract all fields from its "
                    "visual content."
                ),
            )

        pdf_part: dict[str, Any] = {
            "mime_type": "application/pdf",
            "data": pdf_bytes,
        }

        try:
            response = await asyncio.wait_for(
                asyncio.to_thread(
                    self._model.generate_content,
                    [prompt, pdf_part],
                    generation_config=genai.GenerationConfig(
                        response_mime_type="application/json",
                        response_schema=_clean_schema_for_gemini(
                            schema.model_json_schema()
                        ),
                        max_output_tokens=8192,
                    ),
                ),
                timeout=self._timeout,
            )
            raw = response.text
            logger.debug(
                "Multimodal Gemini raw response (%d chars): %s",
                len(raw),
                raw[:500],
            )
            data = json.loads(raw)
            return schema.model_validate(data)
        except TimeoutError:
            logger.warning(
                "Multimodal Gemini call timed out after %.0fs", self._timeout
            )
            RequestContext.bind(error={
                "type": "TimeoutError",
                "message": f"Multimodal Gemini timed out after {self._timeout:.0f}s",
                "code": "LLM_MULTIMODAL_TIMEOUT",
            })
            return None
        except Exception as exc:
            logger.error("Multimodal Gemini extraction failed: %s", exc)
            RequestContext.bind(error={
                "type": type(exc).__name__,
                "message": str(exc)[:200],
                "code": "LLM_MULTIMODAL_FAILED",
            })
            return None

    async def _tesseract_fallback(
        self,
        prompt_template: str,
        pdf_bytes: bytes,
        schema: type[BaseModel],
    ) -> BaseModel | None:
        """Rasterize the PDF, OCR it with Tesseract, then retry the
        text-only Gemini path. Fires only when the primary multimodal /
        text call returned None. Returns None if Tesseract is unavailable
        or yields insufficient text — the engine surfaces the original
        failure in that case.
        """
        try:
            page_images = await asyncio.to_thread(pdf_to_images, pdf_bytes)
        except Exception:
            logger.exception("Tesseract fallback: rasterization failed")
            return None

        if not page_images:
            logger.warning(
                "Tesseract fallback: no pages rasterized; skipping OCR"
            )
            return None

        try:
            ocr_result = await asyncio.to_thread(
                self._tesseract.extract_text, page_images
            )
        except TesseractNotAvailableError as exc:
            logger.warning(
                "Tesseract fallback unavailable: %s. Install tesseract-ocr "
                "locally for on-error OCR; service continues without it.",
                exc,
            )
            RequestContext.bind(error={
                "type": "TesseractNotAvailableError",
                "message": str(exc)[:200],
                "code": "TESSERACT_UNAVAILABLE",
            })
            return None
        except Exception:
            logger.exception("Tesseract fallback: OCR failed")
            return None

        ocr_text = ocr_result.raw_text
        if len(ocr_text.strip()) < 50:
            logger.warning(
                "Tesseract fallback: yielded %d chars (below 50-char floor); "
                "skipping text-path retry",
                len(ocr_text.strip()),
            )
            return None

        logger.info(
            "Tesseract fallback: OCR yielded %d chars, retrying text path",
            len(ocr_text.strip()),
        )
        RequestContext.bind(tesseract_confidence=ocr_result.confidence)

        return await self._call_gemini_dynamic(
            prompt_template, ocr_text, schema
        )


# ---------------------------------------------------------------------------
# Post-extraction safety nets (kept from the old multi-pass engine)
# ---------------------------------------------------------------------------


def _as_number(value: Any) -> float | None:
    """Return `value` as a float iff it's a real numeric (excludes bool and
    strings). Lets mypy narrow the downstream usage."""
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    return None


def _apply_math_consistency_fix(dyn: dict[str, Any]) -> None:
    """Deterministic Pass-4 recovery, carried over from the old multi-pass engine.

    If the LLM emitted subtotal_amount + tax_amount but missed total_amount
    (or vice-versa), fill the missing one in-place. Cheap, no extra LLM call.
    Only runs when values are already canonical floats — we do NOT try to
    coerce strings here (the prompt's canonicalisation is trusted).
    """
    details = (
        dyn.get("canonical_extraction", {}).get("details")
        if isinstance(dyn, dict)
        else None
    )
    if not isinstance(details, dict):
        return

    subtotal = _as_number(details.get("subtotal_amount"))
    tax = _as_number(details.get("tax_amount"))
    total = _as_number(details.get("total_amount"))

    if total is None and subtotal is not None and tax is not None:
        details["total_amount"] = round(subtotal + tax, 2)
        logger.info(
            "Math fix: derived total_amount=%.2f from subtotal+tax",
            details["total_amount"],
        )
    elif subtotal is None and total is not None and tax is not None:
        details["subtotal_amount"] = round(total - tax, 2)
        logger.info(
            "Math fix: derived subtotal_amount=%.2f from total-tax",
            details["subtotal_amount"],
        )


def _score_dynamic_result(dyn: dict[str, Any]) -> QualityScore:
    """Real quality score on the dynamic output — math-consistency + invalid-
    amount checks only. Missing-field completeness checks moved to the worker's
    Normalize step (it surfaces them as user-facing recommendations)."""
    score = 100
    issues: list[str] = []
    invalid_fields: list[str] = []

    details = dyn.get("canonical_extraction", {}).get("details") or {}
    total = _as_number(details.get("total_amount"))
    subtotal = _as_number(details.get("subtotal_amount"))
    tax = _as_number(details.get("tax_amount"))

    # Invalid amounts (negative).
    if total is not None and total < 0:
        score -= 5
        issues.append("negative total_amount")
        invalid_fields.append("total_amount")
    if subtotal is not None and subtotal < 0:
        score -= 5
        issues.append("negative subtotal_amount")
        invalid_fields.append("subtotal_amount")

    # Cross-field math consistency.
    if total is not None and subtotal is not None and tax is not None:
        expected = subtotal + tax
        if abs(expected - total) > 0.01:
            score -= 10
            issues.append(
                f"amount inconsistency: subtotal({subtotal}) + tax({tax}) "
                f"!= total({total})"
            )

    return QualityScore(
        score=max(0, score),
        issues=issues,
        missing_critical=[],
        invalid_fields=invalid_fields,
        passes_used=1,
    )
