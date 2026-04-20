"""Multi-pass extraction engine — quality-gated with early exit."""

from __future__ import annotations

import asyncio
import json
import logging

import google.generativeai as genai
from pydantic import BaseModel

from src.core.request_context import RequestContext
from src.extraction.math_validation import fix_math_consistency
from src.extraction.models import (
    CanonicalFieldSpec,
    ExtractionResult,
    InvoiceExtraction,
    OrgContext,
    QualityScore,
    build_canonical_extraction_model,
)
from src.extraction.quality import confidence_weighted_merge, score_quality
from src.parsing.unstructured_parser import ParseResult
from src.prompts.factory import create_invoice_prompt
from src.prompts.field_specific import FIELD_PROMPTS, FIELD_SCHEMAS
from src.prompts.format_detection import detect_format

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
    """Runs multi-pass extraction with quality-gated early exit."""

    def __init__(
        self,
        primary_model: genai.GenerativeModel,
        fallback_model: genai.GenerativeModel,
        quality_threshold: int = 70,
        max_passes: int = 4,
        timeout_llm: float = 60.0,
    ) -> None:
        self._primary = primary_model
        self._fallback = fallback_model
        self._threshold = quality_threshold
        self._max_passes = max_passes
        self._timeout = timeout_llm

    async def extract(
        self,
        parse_result: ParseResult,
        org_context: OrgContext | None = None,
        max_passes: int | None = None,
        field_specs: list[CanonicalFieldSpec] | None = None,
    ) -> ExtractionResult:
        """Extract structured invoice data with multi-pass quality improvement.

        Phase 5b: when `field_specs` is supplied, the engine builds a dynamic
        Pydantic model from the spec list and runs ONE pass against Gemini using
        that schema + an alias-aware prompt. Multi-pass retries are skipped
        (quality scoring depends on the hardcoded InvoiceExtraction shape). The
        dynamic result is returned in `ExtractionResult.dynamic_result` for the
        caller to lift into `PerInvoiceResult` without the InvoiceExtraction
        transform helpers.
        """
        ctx = org_context or OrgContext()
        text = self._prepare_text(parse_result)

        # --- Phase 5b — dynamic-schema single pass ---
        if field_specs is not None:
            dynamic_model = build_canonical_extraction_model(field_specs)
            prompt = create_invoice_prompt(
                company_name=ctx.company_name,
                field_specs=field_specs,
            )
            dynamic_instance = await self._call_gemini_dynamic(
                self._primary, prompt, text, dynamic_model,
            )
            # Quality reflects the outcome — 100 on success, 0 on Gemini failure.
            # Score feeds the worker's metadata.ocr.quality_score; lying about
            # it would break triage/alerting when the LLM call fails silently.
            if dynamic_instance is None:
                quality = QualityScore(
                    score=0,
                    passes_used=1,
                    issues=["dynamic_extraction_failed"],
                )
            else:
                quality = QualityScore(score=100, passes_used=1, issues=[])
            logger.info(
                "Dynamic extraction: %d fields, passes_used=1, success=%s",
                len(field_specs),
                dynamic_instance is not None,
            )
            return ExtractionResult(
                data=InvoiceExtraction(),
                quality=quality,
                dynamic_result=dynamic_instance.model_dump()
                if dynamic_instance is not None
                else None,
            )

        max_p = max_passes or self._max_passes

        # --- Pass 1: Primary model (Pro), standard prompt ---
        prompt = create_invoice_prompt(company_name=ctx.company_name)
        result = await self._call_gemini(self._primary, prompt, text, InvoiceExtraction)
        quality = score_quality(result, passes_used=1)

        logger.info("Pass 1: score=%d, issues=%s", quality.score, quality.issues)

        if self._is_good_enough(quality) or max_p < 2:
            return ExtractionResult(data=result, quality=quality)

        # --- Pass 2: Chain-of-thought retry with format hints ---
        detected_format = detect_format(result)
        cot_prompt = create_invoice_prompt(
            company_name=ctx.company_name,
            use_cot=True,
            detected_format=detected_format,
        )
        result_2 = await self._call_gemini(self._fallback, cot_prompt, text, InvoiceExtraction)
        quality_2 = score_quality(result_2, passes_used=2)

        merged = confidence_weighted_merge(result, quality, result_2, quality_2)
        quality = score_quality(merged, passes_used=2)

        logger.info("Pass 2: score=%d, issues=%s", quality.score, quality.issues)

        if self._is_good_enough(quality) or max_p < 3:
            return ExtractionResult(data=merged, quality=quality)

        # --- Pass 3: Field-specific re-extraction (parallel) ---
        failing_fields = quality.missing_critical + quality.invalid_fields
        if failing_fields:
            field_results = await asyncio.gather(*[
                self._extract_single_field(field_name, text)
                for field_name in failing_fields
                if field_name in FIELD_PROMPTS
            ])
            merged = self._patch_fields(merged, field_results)
            quality = score_quality(merged, passes_used=3)
            logger.info("Pass 3: score=%d, issues=%s", quality.score, quality.issues)

        if max_p < 4:
            return ExtractionResult(data=merged, quality=quality)

        # --- Pass 4: Cross-field math validation ---
        merged = fix_math_consistency(merged)
        quality = score_quality(merged, passes_used=4)

        logger.info("Pass 4 (math fix): score=%d, issues=%s", quality.score, quality.issues)

        return ExtractionResult(data=merged, quality=quality)

    def _is_good_enough(self, quality: QualityScore) -> bool:
        return quality.score >= self._threshold and len(quality.missing_critical) == 0

    def _prepare_text(self, parse_result: ParseResult) -> str:
        """Combine raw text with table HTML for richer LLM context."""
        parts = [parse_result.raw_text]
        for table in parse_result.tables:
            parts.append(f"\n[TABLE on page {table.page}]\n{table.html}")
        return "\n".join(parts)

    async def _call_gemini(
        self,
        model: genai.GenerativeModel,
        prompt_template: str,
        text: str,
        schema: type[InvoiceExtraction],
    ) -> InvoiceExtraction:
        """Call Gemini with structured JSON output via native response_schema."""
        prompt = prompt_template.format(text=text)
        try:
            response = await asyncio.wait_for(
                asyncio.to_thread(
                    model.generate_content,
                    prompt,
                    generation_config=genai.GenerationConfig(
                        response_mime_type="application/json",
                        response_schema=_clean_schema_for_gemini(schema.model_json_schema()),
                        max_output_tokens=8192,
                    ),
                ),
                timeout=self._timeout,
            )
            raw = response.text
            logger.debug("Gemini raw response (%d chars): %s", len(raw), raw[:500])
            data = json.loads(raw)
            return InvoiceExtraction.model_validate(data)
        except TimeoutError:
            logger.warning("Gemini call timed out after %.0fs", self._timeout)
            RequestContext.bind(error={
                "type": "TimeoutError",
                "message": f"Gemini call timed out after {self._timeout:.0f}s",
                "code": "LLM_TIMEOUT",
            })
            return InvoiceExtraction()
        except Exception as exc:
            logger.error("Gemini extraction failed: %s", exc)
            RequestContext.bind(error={
                "type": type(exc).__name__,
                "message": str(exc)[:200],
                "code": "LLM_EXTRACTION_FAILED",
            })
            return InvoiceExtraction()

    async def _call_gemini_dynamic(
        self,
        model: genai.GenerativeModel,
        prompt_template: str,
        text: str,
        schema: type[BaseModel],
    ) -> BaseModel | None:
        """Call Gemini with a caller-supplied dynamic Pydantic schema.

        Differs from `_call_gemini`: returns the dynamic model instance directly
        (not an InvoiceExtraction). Single pass, no multi-pass retry logic. On
        timeout / failure, returns None — caller surfaces `dynamic_result=None`
        in the ExtractionResult so the worker can persist a degraded invoice.
        """
        prompt = prompt_template.format(text=text)
        try:
            response = await asyncio.wait_for(
                asyncio.to_thread(
                    model.generate_content,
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

    async def _extract_single_field(
        self,
        field_name: str,
        text: str,
    ) -> tuple[str, object]:
        """Extract a single field with a focused prompt."""
        prompt_template = FIELD_PROMPTS.get(field_name)
        schema = FIELD_SCHEMAS.get(field_name)
        if not prompt_template or not schema:
            return (field_name, None)

        prompt = prompt_template.format(text=text)
        try:
            response = await asyncio.to_thread(
                self._fallback.generate_content,
                prompt,
                generation_config=genai.GenerationConfig(
                    response_mime_type="application/json",
                    response_schema=_clean_schema_for_gemini(schema.model_json_schema()),
                ),
            )
            data = json.loads(response.text)
            validated = schema.model_validate(data)
            return (field_name, getattr(validated, "value", None))
        except Exception as exc:
            logger.warning("Field extraction failed for %s: %s", field_name, exc)
            return (field_name, None)

    def _patch_fields(
        self,
        base: InvoiceExtraction,
        field_results: list[tuple[str, object]],
    ) -> InvoiceExtraction:
        """Patch missing/invalid fields with re-extracted values."""
        data = base.model_dump()
        for field_name, value in field_results:
            if value is not None and not data.get(field_name):
                data[field_name] = value
                logger.info("Patched field %s via re-extraction", field_name)
        return InvoiceExtraction(**data)
