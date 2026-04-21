"""Dynamic-schema extraction engine.

Phase 5b: the engine receives a `canonical_fields` spec list from the worker
on every call (system ∪ org canonical fields + aggregated aliases) and builds
a Pydantic response_schema per request.

Phase 6: restores the Pass 2 CoT retry on the dynamic path. When Pass 1's
quality score is below `quality_threshold`, runs a second call with CoT
instructions + format hints derived from Pass 1's detected currency, using
an optional secondary model (`pass2_model`) for independent reasoning. The
two dynamic dicts are combined via `confidence_weighted_merge` before
scoring/returning.

Phase 7: Pass 3 field-specific re-extraction. After Pass 1 (and optional
Pass 2 merge), the engine checks a hardcoded list of critical canonical
fields (`CRITICAL_FIELD_KEYS`). For any field still missing or invalid, it
fires a narrow Gemini call asking for just that value with a `{value: T}`
schema, all in parallel via `asyncio.gather`. Recovered values patch back
into the merged dict without overwriting already-present values. Pass 1 on
its own is still the common path — Passes 2 and 3 only fire when quality
or completeness is off.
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
from src.extraction.quality import confidence_weighted_merge, score_quality
from src.parsing.models import ParseResult
from src.preprocessing.ocr_tesseract import (
    TesseractNotAvailableError,
    TesseractOcrProvider,
)
from src.preprocessing.pdf_utils import pdf_to_images
from src.prompts.factory import create_invoice_prompt
from src.prompts.field_specific import (
    CRITICAL_FIELD_KEYS,
    FIELD_PROMPTS,
    FIELD_SCHEMAS,
)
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
    """Runs dynamic-schema extraction: build Pydantic model from canonical
    fields, call Gemini once (Pass 1). When Pass 1 quality falls below the
    threshold, runs a Pass 2 CoT retry with format hints and merges results.
    """

    def __init__(
        self,
        model: genai.GenerativeModel,
        timeout_llm: float = 60.0,
        pass2_model: genai.GenerativeModel | None = None,
        quality_threshold: int = 70,
    ) -> None:
        self._model = model
        self._timeout = timeout_llm
        # Phase 6 — secondary model for Pass 2 CoT retry. Falls back to the
        # primary model when None (still useful: CoT + format hints alone
        # often unblock a weak Pass 1).
        self._pass2_model = pass2_model or model
        self._quality_threshold = quality_threshold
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
        """Run Gemini with a dynamic Pydantic schema built from `field_specs`.

        Pass 1 always runs; Pass 2 fires conditionally (see below). Before
        returning, applies a deterministic math-consistency fix and computes
        a quality score — the safety nets kept from the old multi-pass engine.
        Gemini failure → `dynamic_result=None` + `quality.score=0` so worker
        telemetry flags the degraded run.

        Phase 2 routing — when `pdf_bytes` is supplied AND
        `parse_result.is_text_based` is False, Pass 1 goes through the
        multimodal Gemini path (PDF read visually). Otherwise Pass 1 uses the
        text-only path. Callers without `pdf_bytes` (tests, segmentation
        re-entry) always get text-only.

        Phase 6 Pass 2 retry — when Pass 1 succeeded, its quality score is
        below `self._quality_threshold`, and `text` is non-empty, a second
        Gemini call runs with chain-of-thought instructions and locale hints
        derived from Pass 1's currency (`detect_format`). Pass 2 uses
        `self._pass2_model` (Flash by default) for an independent reasoning
        path and is merged with Pass 1 via `confidence_weighted_merge`. Pass 2
        is text-only: multimodal-only runs (empty text layer) skip it by the
        `and text` guard — multimodal already had the best view of the PDF.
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
            # Phase 5 — use the shared score_quality() from extraction/quality.py
            # rather than the inline scorer. Adapted to the dynamic-schema shape.
            quality = score_quality(dynamic_result, passes_used=1)

        logger.info(
            "Dynamic extraction Pass 1: %d fields, success=%s, quality=%d, issues=%s",
            len(field_specs),
            dynamic_instance is not None,
            quality.score,
            quality.issues,
        )

        # Phase 6 — Pass 2 retry. Fires when Pass 1 succeeded but the quality
        # score is below the threshold. Uses CoT + format hints derived from
        # Pass 1's currency, and the secondary model (if configured). The two
        # dynamic dicts are merged via confidence_weighted_merge and re-scored.
        # Pass 2 is skipped when text is absent and multimodal already ran
        # (that branch already had the PDF as ground truth — a second text
        # pass over Tesseract output would be noisier).
        if (
            dynamic_result is not None
            and quality.score < self._quality_threshold
            and text  # CoT retry needs a text payload
        ):
            retry_result = await self._run_pass2(
                dynamic_result, field_specs, ctx, text, dynamic_model, quality
            )
            if retry_result is not None:
                dynamic_result = retry_result
                # Phase 8 — per-key merge can pick values from different passes
                # (e.g. Pass 1's subtotal but Pass 2's total), creating a fresh
                # inconsistency even though each input was self-consistent.
                # Re-apply the math fix before scoring.
                _apply_math_consistency_fix(dynamic_result)
                quality = score_quality(dynamic_result, passes_used=2)
                logger.info(
                    "Dynamic extraction Pass 2 merged: quality=%d, issues=%s",
                    quality.score,
                    quality.issues,
                )

        # Phase 7 — Pass 3 field-specific re-extraction. Looks for critical
        # canonical fields that are still missing (option-2 design decision:
        # compute the retry list at decision time rather than maintaining a
        # hidden `missing_critical` accumulator on QualityScore). Each failing
        # field gets its own narrow Gemini call with a `{value: T}` schema,
        # all run in parallel. Text-only — same rationale as Pass 2.
        if dynamic_result is not None and text:
            failing_fields = _pass3_targets(dynamic_result, quality, field_specs)
            if failing_fields:
                passes_so_far = quality.passes_used
                patched = await self._run_pass3(
                    dynamic_result, failing_fields, text
                )
                if patched is not None:
                    dynamic_result = patched
                    # Phase 8 — Pass 4 math fix runs again after Pass 3 so a
                    # freshly-recovered subtotal (or tax) can unlock the other
                    # derived amount fields without another LLM call.
                    _apply_math_consistency_fix(dynamic_result)
                    quality = score_quality(
                        dynamic_result, passes_used=passes_so_far + 1
                    )
                    logger.info(
                        "Dynamic extraction Pass 3 patched: fields=%s, "
                        "quality=%d, issues=%s",
                        failing_fields,
                        quality.score,
                        quality.issues,
                    )

        return ExtractionResult(quality=quality, dynamic_result=dynamic_result)

    async def _run_pass2(
        self,
        pass1_result: dict[str, Any],
        field_specs: list[CanonicalFieldSpec],
        ctx: OrgContext,
        text: str,
        dynamic_model: type[BaseModel],
        pass1_quality: QualityScore,
    ) -> dict[str, Any] | None:
        """Run the Pass 2 CoT retry and merge with Pass 1 by confidence.

        Returns the merged dict, or None when the retry call failed (caller
        keeps the Pass 1 result). Runs on the secondary model with CoT +
        detected-format hints derived from Pass 1's currency.
        """
        detected = detect_format(pass1_result)
        RequestContext.bind(
            pass2_triggered=True,
            detected_currency=detected.currency,
            detected_number_format=detected.number_format,
            detected_tax_term=detected.tax_term,
        )

        cot_prompt = create_invoice_prompt(
            company_name=ctx.company_name,
            field_specs=field_specs,
            use_cot=True,
            detected_format=detected,
        )
        instance = await self._call_gemini_dynamic(
            cot_prompt, text, dynamic_model, model=self._pass2_model,
        )
        if instance is None:
            logger.info("Dynamic extraction Pass 2: retry call returned None; keeping Pass 1")
            return None

        pass2_dict = instance.model_dump()
        _apply_math_consistency_fix(pass2_dict)
        pass2_quality = score_quality(pass2_dict, passes_used=2)
        logger.info(
            "Dynamic extraction Pass 2 raw: quality=%d, issues=%s",
            pass2_quality.score,
            pass2_quality.issues,
        )

        return confidence_weighted_merge(
            pass1_result, pass1_quality, pass2_dict, pass2_quality
        )

    async def _run_pass3(
        self,
        current_result: dict[str, Any],
        failing_fields: list[str],
        text: str,
    ) -> dict[str, Any] | None:
        """Fire one focused Gemini call per failing field (in parallel) and
        patch returned values back into `current_result`.

        Each call uses the secondary (pass2) model — Flash is plenty for a
        single-value extraction and keeps Pass 3 cheap. Returns the patched
        dict (same object, mutated) or None when every retry returned None
        (no patches → caller keeps the prior result to avoid a redundant
        re-score pass).
        """
        RequestContext.bind(
            pass3_triggered=True,
            pass3_fields=list(failing_fields),
        )

        tasks = [
            self._extract_single_field(field_name, text)
            for field_name in failing_fields
        ]
        results = await asyncio.gather(*tasks)

        details = _details_mut(current_result)
        patched_any = False
        for field_name, value in results:
            if value is None or value == "":
                continue
            # `_pass3_targets` already decided this field needs recovery —
            # either it was missing, or it was in `quality.invalid_fields`
            # (negative amount). Either way, if the narrow retry returns a
            # value, use it. We don't preserve the broken value just because
            # it's "present".
            details[field_name] = value
            patched_any = True
            logger.info(
                "Pass 3: patched %s = %r via single-field retry",
                field_name,
                value,
            )

        return current_result if patched_any else None

    async def _extract_single_field(
        self,
        field_name: str,
        text: str,
    ) -> tuple[str, Any]:
        """Run one narrow Gemini call asking for a single field's value.

        Returns (field_name, value_or_None). None on unknown field, timeout,
        parse failure, or when Gemini returns `{value: null}`.
        """
        prompt_template = FIELD_PROMPTS.get(field_name)
        schema = FIELD_SCHEMAS.get(field_name)
        if not prompt_template or not schema:
            return (field_name, None)

        instance = await self._call_gemini_dynamic(
            prompt_template, text, schema, model=self._pass2_model
        )
        if instance is None:
            return (field_name, None)
        return (field_name, getattr(instance, "value", None))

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
        model: genai.GenerativeModel | None = None,
    ) -> BaseModel | None:
        """Call Gemini with a dynamic Pydantic schema as response_schema.
        On timeout / failure returns None (caller surfaces degraded quality).

        `model` (Phase 6) — overrides the primary model for this call; used
        by the Pass 2 CoT retry. Defaults to the engine's primary model.
        """
        # Use str.replace rather than .format(): the prompt template contains
        # literal JSON examples like {"Invoice No.": "INV-001"} that .format
        # would parse as placeholders and crash on. The only real placeholder
        # we need to fill is {text}, so a targeted replace is safer.
        prompt = prompt_template.replace("{text}", text)
        active_model = model or self._model
        try:
            response = await asyncio.wait_for(
                asyncio.to_thread(
                    active_model.generate_content,
                    prompt,
                    generation_config=genai.GenerationConfig(
                        response_mime_type="application/json",
                        response_schema=_clean_schema_for_gemini(
                            schema.model_json_schema()
                        ),
                        # 32K accommodates complex PDFs (5+ pages, many
                        # line items). 8K was hitting mid-JSON truncation on
                        # multi-page tables, surfacing as "Expecting property
                        # name enclosed in double quotes" parse errors.
                        max_output_tokens=32768,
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
                        # 32K accommodates complex PDFs (5+ pages, many
                        # line items). 8K was hitting mid-JSON truncation on
                        # multi-page tables, surfacing as "Expecting property
                        # name enclosed in double quotes" parse errors.
                        max_output_tokens=32768,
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
    """Phase 8 — deterministic Pass-4 recovery over the canonical amount fields.

    Only fills missing fields — never overwrites a value the LLM already
    emitted (that's Pass 3's job, and it's gated differently). Cheap, no
    extra LLM calls. Uses canonical float values; strings are ignored (the
    prompt's canonicalisation is trusted — see Shift D).

    Derivations (first match wins for each output field):
      1. tax_amount   = round(subtotal * tax_rate / 100, 2)  [rate + subtotal]
      2. total_amount = round(subtotal + tax, 2)             [subtotal + tax]
      3. subtotal_amount = round(total - tax, 2)             [total + tax]
      4. tax_amount   = round(total - subtotal, 2)           [total + subtotal]
      5. tax_rate     = round(100 * tax / subtotal, 2)       [tax + subtotal]
         (guard: only when 0 < rate <= 100, to filter garbage)

    Additionally: if line_items carry extended_price, warn when the sum
    diverges from subtotal by more than $0.50 — observational only, we do
    NOT mutate subtotal from line items since a mismatch often means the
    line-item extraction is incomplete, not that the subtotal is wrong.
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
    tax_rate = _as_number(details.get("tax_rate"))

    # 1. tax from rate + subtotal.
    if tax is None and tax_rate is not None and subtotal is not None and subtotal > 0:
        tax = round(subtotal * (tax_rate / 100.0), 2)
        details["tax_amount"] = tax
        logger.info(
            "Math fix: derived tax_amount=%.2f from rate=%.2f%% * subtotal=%.2f",
            tax, tax_rate, subtotal,
        )

    # 2. total from subtotal + tax.
    if total is None and subtotal is not None and tax is not None:
        total = round(subtotal + tax, 2)
        details["total_amount"] = total
        logger.info(
            "Math fix: derived total_amount=%.2f from subtotal+tax",
            total,
        )

    # 3. subtotal from total - tax.
    if subtotal is None and total is not None and tax is not None:
        subtotal = round(total - tax, 2)
        details["subtotal_amount"] = subtotal
        logger.info(
            "Math fix: derived subtotal_amount=%.2f from total-tax",
            subtotal,
        )

    # 4. tax from total - subtotal.
    if tax is None and total is not None and subtotal is not None:
        tax = round(total - subtotal, 2)
        details["tax_amount"] = tax
        logger.info(
            "Math fix: derived tax_amount=%.2f from total-subtotal",
            tax,
        )

    # 5. tax_rate from tax / subtotal — guard against garbage rates.
    if (
        tax_rate is None
        and tax is not None
        and subtotal is not None
        and subtotal > 0
    ):
        candidate = round((tax / subtotal) * 100.0, 2)
        if 0 < candidate <= 100:
            details["tax_rate"] = candidate
            logger.info("Math fix: derived tax_rate=%.2f%%", candidate)

    _warn_line_items_vs_subtotal(dyn, subtotal)


def _warn_line_items_vs_subtotal(
    dyn: dict[str, Any], subtotal: float | None
) -> None:
    """Log a warning when line_items.extended_price sum diverges from subtotal.

    Observational only — we don't mutate either side. Line-item extraction
    can miss rows (partial sum), or a vendor may have fees outside line
    items that land in the subtotal. Logging surfaces the divergence so
    operators can spot systematic drift per vendor.
    """
    if subtotal is None or subtotal <= 0:
        return
    line_items = dyn.get("line_items")
    if not isinstance(line_items, list) or not line_items:
        return

    items_sum = 0.0
    found_any = False
    for li in line_items:
        if not isinstance(li, dict):
            continue
        canonical = li.get("canonical_extraction")
        if not isinstance(canonical, dict):
            continue
        ext = _as_number(canonical.get("extended_price"))
        if ext is None:
            continue
        items_sum += ext
        found_any = True

    if not found_any:
        return

    delta = abs(items_sum - subtotal)
    if delta > 0.50:
        logger.warning(
            "Math fix: line_items extended_price sum (%.2f) diverges from "
            "subtotal_amount (%.2f) by %.2f — possible missing row",
            items_sum, subtotal, delta,
        )


# Phase 5 — the inline _score_dynamic_result() that used to live here was
# replaced by the richer extraction.quality.score_quality(), which adds
# critical-field completeness checks + tax-rate sanity alongside the
# negative-amount and math-consistency checks the old inline version did.


def _details_mut(dyn: dict[str, Any]) -> dict[str, Any]:
    """Return a mutable reference to `canonical_extraction.details`, creating
    the sub-dicts if absent. Used by Pass 3 to patch recovered values in
    place without the caller worrying about shape."""
    ce = dyn.setdefault("canonical_extraction", {})
    if not isinstance(ce, dict):
        ce = {}
        dyn["canonical_extraction"] = ce
    details = ce.setdefault("details", {})
    if not isinstance(details, dict):
        details = {}
        ce["details"] = details
    return details


def _pass3_targets(
    dyn: dict[str, Any],
    quality: QualityScore,
    field_specs: list[CanonicalFieldSpec],
) -> list[str]:
    """Build the Pass 3 retry list from the current state of the extraction.

    Option-2 design: rather than relying on a `missing_critical` list maintained
    by the scorer (which Phase 5 intentionally stripped — completeness moved
    to the worker), we scan the current details dict for critical canonical
    fields that are still missing, combine that with the scorer's
    `invalid_fields` (negative amounts), and return the union.

    A field is eligible for Pass 3 only when:
      - It's in our `CRITICAL_FIELD_KEYS` constant (or in `quality.invalid_fields`), AND
      - It has an entry in FIELD_PROMPTS (Pass 3 needs a prompt+schema), AND
      - The worker asked for it in `field_specs` (no point re-extracting a
        field the org doesn't track — narrow retry on unused keys wastes
        Gemini calls).
    """
    spec_keys = {s.field_key for s in field_specs}
    details = dyn.get("canonical_extraction", {}).get("details")
    details = details if isinstance(details, dict) else {}

    targets: list[str] = []
    for key in CRITICAL_FIELD_KEYS:
        if key not in FIELD_PROMPTS or key not in spec_keys:
            continue
        value = details.get(key)
        if value is None or value == "":
            targets.append(key)

    # Invalid fields (e.g. negative total) — try to recover via focused retry.
    for key in quality.invalid_fields:
        if (
            key in FIELD_PROMPTS
            and key in spec_keys
            and key not in targets
        ):
            targets.append(key)

    return targets
