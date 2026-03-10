"""LlmExtractor and LlmClassifier implementations using Google Gemini.

Adapted from backend/AI_Processing/gemini.py — preserves the exact prompt
templates for extraction (extract_data) and classification
(classify_descriptions_with_llm), including the 52-category list.

Key changes from the original:
- Async interface matching LlmExtractor/LlmClassifier protocols
- Uses google-genai SDK (v1.x) with native async support
- Supports INVOICE_TEST_MODE for deterministic stubs
- Returns structured ExtractionResult instead of raw dict
- Uses Gemini structured output (response_schema) for reliable field names
- Page-level batched extraction for very large invoices (>= 8 pages)

Note: google-genai does not ship py.typed / inline stubs as of v1.x,
so imports use ``# type: ignore[import-untyped]``.
"""

from __future__ import annotations

import asyncio
import json
from typing import Any

from google import genai  # type: ignore[import-untyped]
from google.genai import types  # type: ignore[import-untyped]

from src.domain.exceptions import ExtractionError, ProviderError
from src.ports.llm import (
    CustomerInfoSchema,
    ExtractionResult,
    HeaderExtractionSchema,
    HeaderNumericConfidenceSchema,
    InvoiceExtractionSchema,
    InvoiceInfoSchema,
    PageLineItemsSchema,
    RepairResult,
    VendorInfoSchema,
)
from src.utils.json_parsing import parse_llm_output
from src.utils.logging import get_logger
from src.utils.retry import adapter_retry, with_timeout

logger = get_logger(__name__)

DEFAULT_MODEL = "gemini-2.5-flash"

# Invoices with >= this many pages use batched (per-page) extraction.
# With 65K output tokens (~1,000 line items capacity), batching is only
# needed for very large invoices.
BATCH_PAGE_THRESHOLD = 2

_FINANCIAL_HEADER_FIELDS = {
    "subtotal",
    "tax",
    "freight",
    "shipping",
    "discount",
    "total",
}

# ---------------------------------------------------------------------------
# Extraction prompts
# ---------------------------------------------------------------------------
EXTRACTION_PROMPT = """\
You are an intelligent invoice data segregator. \
Read the raw text and extract the key invoice metadata and line items.

Additionally, classify the document type. Common types include:
- "invoice" — a billing document requesting payment for goods or services
- "receipt" — confirmation of payment already made
- "packing_slip" — a list of items shipped (no pricing)
- "purchase_order" — a buyer's order document (not a bill)
- "menu" — a food/product menu or price list
- "statement" — a summary of account activity
- "credit_memo" — a credit or refund document
- "other" — any document that doesn't match the above categories

Set is_invoice_confidence to a value between 0.0 and 1.0 indicating how confident \
you are that this is an invoice (a document requesting payment).

Extraction rules:
- All dates (date, due_date) must be returned in YYYY-MM-DD format regardless of how \
they appear on the invoice. For example, "05.02.2025" on a German invoice is \
2025-02-05, and "02/05/2025" on a US invoice is 2025-02-05.
- description must always be extracted. Capture the full product name/description.
- quantity must always be extracted. If the invoice shows "2x" or "2 CS", extract 2.
- If quantity is not explicitly shown, infer it from extended_price / unit_price when possible.
- If a line item has "T/WT =" then replace size with the T/WT value.
- misc_charges includes all charges not captured by subtotal or tax.
- tax_amount: extract per-line-item tax. It may appear as (a) a column within the line \
item row, or (b) a separate "SALES TAX" row immediately following a service line — in \
case (b), associate it with the preceding item. Do NOT create separate line items for \
tax-only rows.
- PRICING RELATIONSHIP: extended_price = quantity × unit_price. If the invoice shows \
a line total (extended price) and a quantity > 1, the unit_price is the per-unit amount \
(extended_price ÷ quantity), NOT the line total. Never copy extended_price into unit_price.
- UNIT vs SIZE: The "unit" field is the unit of measure for ordering: EA (each), CS (case), \
CASE, LB (pound), OZ (ounce), GAL (gallon), PK (pack), BX (box), etc. Weight descriptors \
like "2 #", "10 #", "5 LB", or "10LB" are SIZE values, not unit values. The "#" symbol \
means pounds. Extract the weight descriptor into "size" and set unit to a standard UOM code.
- PACK vs QUANTITY: "pack" is the number of sub-items per case (e.g., "6/1 GAL" means \
pack=6, size="1", unit="GAL"). "quantity" is the number of cases/units ordered or shipped. \
Do not confuse pack count with order quantity.
- ROW ALIGNMENT: Each line item's prices MUST correspond to the SAME row as its description. \
Invoices are tabular — carefully match each description to the price columns on the same row. \
Never skip a row's price and shift subsequent prices down. If a row's price column is blank \
or unreadable, set unit_price and extended_price to null for THAT item rather than borrowing \
the price from a neighboring row. Every line item must have its own price or explicitly null.

Raw invoice text follows:
"""

HEADER_EXTRACTION_PROMPT = """\
You are an intelligent invoice data segregator. \
Extract ONLY the invoice header metadata from this text. \
Do NOT extract line items.

Additionally, classify the document type. Common types include:
- "invoice" — a billing document requesting payment for goods or services
- "receipt" — confirmation of payment already made
- "packing_slip" — a list of items shipped (no pricing)
- "purchase_order" — a buyer's order document (not a bill)
- "menu" — a food/product menu or price list
- "statement" — a summary of account activity
- "credit_memo" — a credit or refund document
- "other" — any document that doesn't match the above categories

Set is_invoice_confidence to a value between 0.0 and 1.0 indicating how confident \
you are that this is an invoice (a document requesting payment).

All dates (date, due_date) must be returned in YYYY-MM-DD format regardless of how \
they appear on the invoice.
- Return numeric_confidence values (0.0-1.0) for: subtotal, tax, freight, shipping, \
discount, and total when present.

Raw invoice text follows:
"""

LINE_ITEMS_PROMPT = """\
You are an intelligent invoice data segregator. \
Extract ALL line items from this invoice page. \
Focus only on product/item rows with descriptions and prices.

Extraction rules:
- description must always be extracted. Capture the full product name/description.
- quantity must always be extracted. If the invoice shows "2x" or "2 CS", extract 2.
- If quantity is not explicitly shown, infer it from extended_price / unit_price when possible.
- If a line item has "T/WT =" then replace size with the T/WT value.
- tax_amount: extract per-line-item tax. It may appear as (a) a column within the line \
item row, or (b) a separate "SALES TAX" row immediately following a service line — in \
case (b), associate it with the preceding item. Do NOT create separate line items for \
tax-only rows.
- PRICING RELATIONSHIP: extended_price = quantity × unit_price. If the invoice shows \
a line total (extended price) and a quantity > 1, the unit_price is the per-unit amount \
(extended_price ÷ quantity), NOT the line total. Never copy extended_price into unit_price.
- UNIT vs SIZE: The "unit" field is the unit of measure for ordering: EA (each), CS (case), \
CASE, LB (pound), OZ (ounce), GAL (gallon), PK (pack), BX (box), etc. Weight descriptors \
like "2 #", "10 #", "5 LB", or "10LB" are SIZE values, not unit values. The "#" symbol \
means pounds. Extract the weight descriptor into "size" and set unit to a standard UOM code.
- PACK vs QUANTITY: "pack" is the number of sub-items per case (e.g., "6/1 GAL" means \
pack=6, size="1", unit="GAL"). "quantity" is the number of cases/units ordered or shipped. \
Do not confuse pack count with order quantity.
- ROW ALIGNMENT: Each line item's prices MUST correspond to the SAME row as its description. \
Invoices are tabular — carefully match each description to the price columns on the same row. \
Never skip a row's price and shift subsequent prices down. If a row's price column is blank \
or unreadable, set unit_price and extended_price to null for THAT item rather than borrowing \
the price from a neighboring row. Every line item must have its own price or explicitly null.
- Return numeric confidence fields (0.0-1.0) for quantity_confidence, unit_price_confidence, \
extended_price_confidence, and tax_amount_confidence when those numeric values are present.

Raw invoice page text follows:
"""

REPAIR_PROMPT = """\
You are an invoice data repair assistant. The original extraction produced line items \
with possible price-row misalignment — some items have no prices while the invoice \
total does not match the sum of extracted prices.

Re-examine the raw invoice text below and correct EACH line item's unit_price and \
extended_price. Rules:
- Match each description to its price on the SAME row in the original text.
- If a line item genuinely has no price on the invoice, set unit_price and extended_price to null.
- extended_price = quantity × unit_price.
- Do NOT invent prices. Only extract what appears in the original text.
- Preserve all other fields (description, quantity, item_code, size, unit, tax_amount) unchanged.

Invoice total (for reference): {total}

Current extracted line items (JSON):
{current_items}

Raw invoice text:
{raw_text}
"""

CLASSIFICATION_PROMPT = """You are a product classification assistant. \
Your task is to assign each product description into one of the \
following categories:
        COS-SEAFOOD
        COS-KITCHEN ALCOHOL
        COS-N/A BEVERAGES
        COS-LIQUOR
        COS-BEER
        COS-WINE
        COS-BAR CONSUMABLES
        CARTAGE FEES
        COS-MEAT
        COS-POULTRY
        COS-PRODUCE
        COS-DAIRY
        COS-REBATES-FO0D
        COS-OTHER
        COS-MERCHANDISE
        UNIFORMS
        LINEN
        RESTAURANT SUPPLIES
        RESTAURANT SUPPLIES - PAPER PLASTIC
        RESTAURANT SUPPLIES - SMALLWARES
        RESTAURANT SUPPLIES - CHEMICALS
        TO GO SUPPLIES
        R&M <$1,000
        RECURRING MAINTENANCE
        REAL ESTATE & CONSTRUCTION
        MUSIC & ENTERTAINMENT
        BAR EXPENSES
        MISC EXPENSES
        WATER & SEWER
        ELECTRIC
        GAS
        SECURITY SERVICES
        WASTE/RENDERING SERVICES
        TELEPHONE
        PEST CONTROL
        OFFICE SUPPLIES
        DUES & SUBSCRIPTIONS
        TRAVEL-TRANSPORTATION
        TRAVEL-RENTAL CAR
        TRAVEL-LODGING
        TRAVEL-MEALS/EMPLOYEE
        TRAVEL/OTHER
        TEAM MEETINGS
        FOOD & ENTERTAINMENT
        POSTAGE/FREIGHT/COURIER
        MISC G&A
        CONSULTING SERVICES
        LEGAL FEES
        ACCOUNTING FEES
        OTHER PROFESSIONAL FEES
        LIQUOR TAXES & LICENSES
        RESEARCH & DEVELOPMENT
        RESEARCH AND DEVELOPMENT-FOO
        BUILDING MAINTENANCE AND REPAI
        EQUIPMENT RENTAL
        BASE RENT
        842 LEASE EXPENSE
        R/E CONTIGENT RENT
        R/E DEFERRED RENT
        R/E CAM
        R/E TAXES
        FRANCHISE ROYALTY
        BUILDING/PROPERTY INSURANCE
        LIABILITY INSURANCE
        WC INSURANCE
        OTHER INSURANCE
        INTEREST INCOME
        INTEREST EXPENSE
        LATE FEES

        Only respond with a JSON dictionary like:
        {{
        ItemCode1 : Category,
        ItemCode2 : Category
        }}
        NOTE: if any of the itemcodes is None, then set all itemcodes as serial numbers
        Descriptions to classify:
        {desc_block}
        """


def _stub_extraction() -> ExtractionResult:
    return ExtractionResult(
        invoice_info={"number": "TEST-001", "date": "2025-01-01", "total": "0.00"},
        vendor_info={"name": "Test Vendor", "address": "123 Test St"},
        customer_info={"name": "Test Customer", "address": "456 Sample Ave"},
        line_items=[
            {
                "quantity": 1,
                "size": "1",
                "unit": "EA",
                "description": "Test Item",
                "item_code": "TEST-001",
                "unit_price": 0.00,
                "extended_price": 0.00,
                "tax_amount": None,
            }
        ],
        raw_response="{}",
        document_type="invoice",
        is_invoice_confidence=0.95,
        numeric_confidence={"header": {"total": 0.95}},
    )


def _stub_repair(items: list[dict[str, Any]]) -> RepairResult:
    return RepairResult(line_items=items, raw_response="{}")


def _stub_classification(items: list[dict[str, Any]]) -> dict[str, str]:
    mapping: dict[str, str] = {}
    for idx, item in enumerate(items):
        code = item.get("item_code") or f"ITEM-{idx + 1}"
        mapping[str(code)] = "COS-OTHER"
    return mapping


class GeminiLlmExtractor:
    """Extracts structured invoice data from OCR text using Gemini."""

    def __init__(
        self,
        api_key: str,
        test_mode: bool = False,
        model_name: str = DEFAULT_MODEL,
        timeout: float = 90.0,
        max_retries: int = 3,
    ) -> None:
        self._test_mode = test_mode
        self._model_name = model_name
        self._timeout = timeout
        self._max_retries = max_retries
        # Skip client creation in test mode (no API calls, no real key needed)
        self._client: genai.Client | None = None
        if not test_mode:
            self._client = genai.Client(api_key=api_key)

    async def _call_gemini(
        self,
        prompt: str,
        schema: type[Any],
    ) -> Any:
        """Single Gemini API call with timeout. Returns the parsed Pydantic model.

        Raises ProviderError on truncation, safety blocks, or API errors.
        """
        assert self._client is not None, "Client not available in test mode"
        try:
            result = await with_timeout(
                self._generate(prompt, schema),
                timeout=self._timeout,
                operation_name="Gemini extraction",
            )
            return result
        except ProviderError:
            raise
        except Exception as exc:
            raise ProviderError(f"Gemini extraction failed: {exc}") from exc

    async def _generate(self, prompt: str, schema: type[Any]) -> Any:
        """Native async Gemini call with finish_reason checking."""
        assert self._client is not None
        response = await self._client.aio.models.generate_content(
            model=self._model_name,
            contents=prompt,
            config=types.GenerateContentConfig(
                temperature=0,
                max_output_tokens=65536,
                response_mime_type="application/json",
                response_schema=schema,
                thinking_config=types.ThinkingConfig(thinking_budget=0),
            ),
        )

        # Check finish_reason BEFORE accessing .parsed/.text — when
        # finish_reason is MAX_TOKENS, both are None.
        if response.candidates:
            finish_reason = response.candidates[0].finish_reason
            if finish_reason and finish_reason.name != "STOP":
                logger.warning(
                    "Gemini finish_reason=%s (expected STOP); "
                    "response may be truncated or blocked",
                    finish_reason.name,
                )
                if finish_reason.name == "MAX_TOKENS":
                    raise ProviderError(
                        "Gemini extraction truncated (MAX_TOKENS) — "
                        "invoice may have too many line items for a single call"
                    )

        # Try auto-parsed Pydantic first
        if response.parsed is not None:
            return response.parsed

        # Fallback: response.text may have valid JSON even if .parsed failed
        if response.text:
            logger.debug(
                "response.parsed was None but response.text has %d chars; "
                "attempting manual parse",
                len(response.text),
            )
            return response.text

        raise ProviderError(
            "Gemini returned empty response (both .parsed and .text are None)"
        )

    async def extract_invoice_data(
        self,
        raw_text: str,
        page_texts: list[str] | None = None,
    ) -> ExtractionResult:
        if self._test_mode:
            logger.info("Test mode: returning stub extraction")
            return _stub_extraction()

        # Use batched extraction for large invoices
        if page_texts and len(page_texts) >= BATCH_PAGE_THRESHOLD:
            logger.info(
                "Using batched extraction (%d pages >= threshold %d)",
                len(page_texts),
                BATCH_PAGE_THRESHOLD,
            )
            return await self._extract_batched(page_texts)

        # Single-shot extraction (handles most invoices with 65K token budget)
        return await self._extract_single(raw_text)

    async def _extract_single(self, raw_text: str) -> ExtractionResult:
        """Standard single-shot extraction."""
        prompt = EXTRACTION_PROMPT + raw_text
        max_parse_attempts = 2
        last_exc: Exception | None = None

        for parse_attempt in range(1, max_parse_attempts + 1):
            # Provider-level retry (tenacity) wraps each Gemini call
            async for attempt in adapter_retry(max_attempts=self._max_retries):
                with attempt:
                    result = await self._call_gemini(prompt, InvoiceExtractionSchema)

            # result is either a Pydantic model (auto-parsed) or a raw string
            if isinstance(result, InvoiceExtractionSchema):
                return self._schema_to_result(result)

            # Raw string fallback
            response_text = str(result)
            logger.debug(
                "Gemini response length=%d chars (attempt %d)",
                len(response_text),
                parse_attempt,
            )

            try:
                parsed = InvoiceExtractionSchema.model_validate_json(response_text)
            except Exception as exc:
                last_exc = exc
                if parse_attempt < max_parse_attempts:
                    logger.warning(
                        "Structured parse failed on attempt %d (%s); retrying",
                        parse_attempt,
                        exc,
                    )
                    continue
                logger.warning(
                    "Structured parse failed on attempt %d (%s); "
                    "falling back to json5 parser",
                    parse_attempt,
                    exc,
                )
                return self._fallback_parse(response_text)

            return self._schema_to_result(parsed)

        raise ExtractionError(
            f"Extraction failed after {max_parse_attempts} attempts: {last_exc}"
        )

    async def _extract_batched(self, page_texts: list[str]) -> ExtractionResult:
        """Page-level batched extraction for very large invoices.

        Pass 1: Extract header candidates from each page.
        Pass 2: Extract line items from each page in parallel.
        """
        # Pass 1: header extraction per page
        header_tasks = [self._extract_page_header(page) for page in page_texts]
        header_results = await asyncio.gather(*header_tasks, return_exceptions=True)

        successful_headers: list[HeaderExtractionSchema] = []
        page_headers_trace: list[dict[str, Any]] = []
        failed_header_pages = 0
        for i, header_result in enumerate(header_results):
            if isinstance(header_result, BaseException):
                logger.warning("Page %d header extraction failed: %s", i + 1, header_result)
                failed_header_pages += 1
                page_headers_trace.append({"page": i + 1, "error": str(header_result)})
                continue
            successful_headers.append(header_result)
            page_headers_trace.append(
                {
                    "page": i + 1,
                    "invoice_information": header_result.invoice_information.model_dump(
                        exclude_none=True
                    ),
                    "vendor_information": header_result.vendor_information.model_dump(
                        exclude_none=True
                    ),
                    "customer_information": header_result.customer_information.model_dump(
                        exclude_none=True
                    ),
                    "document_classification": header_result.document_classification.model_dump(
                        exclude_none=True
                    ),
                    "numeric_confidence": (
                        header_result.numeric_confidence.model_dump(exclude_none=True)
                        if header_result.numeric_confidence
                        else {}
                    ),
                }
            )

        if not successful_headers:
            raise ExtractionError("Batched extraction failed: no page headers extracted")

        merged_header = self._merge_page_headers(successful_headers)

        # Pass 2: line items from each page
        tasks = [self._extract_page_items(page) for page in page_texts]
        page_results = await asyncio.gather(*tasks, return_exceptions=True)

        # Merge line items, track failures
        all_items: list[dict[str, Any]] = []
        failed_pages = 0
        for i, page_result in enumerate(page_results):
            if isinstance(page_result, BaseException):
                logger.warning(
                    "Page %d line item extraction failed: %s", i + 1, page_result
                )
                failed_pages += 1
                continue
            all_items.extend(page_result)

        # If more than half the pages failed, raise rather than returning partial data
        if failed_pages > len(page_texts) // 2:
            raise ExtractionError(
                f"Batched extraction failed: {failed_pages}/{len(page_texts)} "
                f"pages errored"
            )

        if failed_pages:
            logger.warning(
                "Batched extraction: %d/%d pages failed, %d items extracted",
                failed_pages,
                len(page_texts),
                len(all_items),
            )

        doc_class = merged_header.document_classification
        return ExtractionResult(
            invoice_info=merged_header.invoice_information.model_dump(exclude_none=True),
            vendor_info=merged_header.vendor_information.model_dump(exclude_none=True),
            customer_info=merged_header.customer_information.model_dump(exclude_none=True),
            line_items=all_items,
            raw_response="[batched]",
            document_type=doc_class.document_type,
            is_invoice_confidence=doc_class.is_invoice_confidence,
            numeric_confidence={
                "header": (
                    merged_header.numeric_confidence.model_dump(exclude_none=True)
                    if merged_header.numeric_confidence
                    else {}
                )
            },
            extraction_trace={
                "page_headers": page_headers_trace,
                "failed_header_pages": failed_header_pages,
            },
        )

    async def _extract_page_header(self, page_text: str) -> HeaderExtractionSchema:
        """Extract invoice header from a single page."""
        prompt = HEADER_EXTRACTION_PROMPT + page_text
        async for attempt in adapter_retry(max_attempts=self._max_retries):
            with attempt:
                result = await self._call_gemini(prompt, HeaderExtractionSchema)

        if isinstance(result, HeaderExtractionSchema):
            return result
        return HeaderExtractionSchema.model_validate_json(str(result))

    @staticmethod
    def _merge_page_headers(
        headers: list[HeaderExtractionSchema],
    ) -> HeaderExtractionSchema:
        """Merge page-level header candidates with deterministic precedence.

        Rules:
        - Identity/header fields: first non-empty value wins.
        - Financial roll-up fields: last non-empty value wins.
        """
        first = headers[0]

        merged_invoice: dict[str, Any] = {}
        merged_vendor: dict[str, Any] = {}
        merged_customer: dict[str, Any] = {}
        merged_numeric: dict[str, float] = {}

        for header in headers:
            invoice_info = header.invoice_information.model_dump(exclude_none=True)
            for key, value in invoice_info.items():
                if value is None or (isinstance(value, str) and not value.strip()):
                    continue
                if key in _FINANCIAL_HEADER_FIELDS:
                    merged_invoice[key] = value
                elif key not in merged_invoice:
                    merged_invoice[key] = value

            for key, value in header.vendor_information.model_dump(exclude_none=True).items():
                if value is None or (isinstance(value, str) and not value.strip()):
                    continue
                if key not in merged_vendor:
                    merged_vendor[key] = value

            for key, value in header.customer_information.model_dump(exclude_none=True).items():
                if value is None or (isinstance(value, str) and not value.strip()):
                    continue
                if key not in merged_customer:
                    merged_customer[key] = value

            page_numeric = (
                header.numeric_confidence.model_dump(exclude_none=True)
                if header.numeric_confidence
                else {}
            )
            for key, value in page_numeric.items():
                if key in _FINANCIAL_HEADER_FIELDS:
                    merged_numeric[key] = value
                elif key not in merged_numeric:
                    merged_numeric[key] = value

        return HeaderExtractionSchema(
            invoice_information=InvoiceInfoSchema(**merged_invoice),
            vendor_information=VendorInfoSchema(**merged_vendor),
            customer_information=CustomerInfoSchema(**merged_customer),
            document_classification=first.document_classification,
            numeric_confidence=(
                HeaderNumericConfidenceSchema(**merged_numeric)
                if merged_numeric
                else None
            ),
        )

    async def _extract_page_items(self, page_text: str) -> list[dict[str, Any]]:
        """Extract line items from a single page."""
        prompt = LINE_ITEMS_PROMPT + page_text

        async for attempt in adapter_retry(max_attempts=self._max_retries):
            with attempt:
                result = await self._call_gemini(prompt, PageLineItemsSchema)

        if isinstance(result, PageLineItemsSchema):
            return [item.model_dump(exclude_none=True) for item in result.line_items]

        parsed = PageLineItemsSchema.model_validate_json(str(result))
        return [item.model_dump(exclude_none=True) for item in parsed.line_items]

    async def repair_line_items(
        self,
        raw_text: str,
        current_items: list[dict[str, Any]],
        invoice_total: float | None,
    ) -> RepairResult:
        if self._test_mode:
            logger.info("Test mode: returning stub repair")
            return _stub_repair(current_items)

        total_str = f"${invoice_total:,.2f}" if invoice_total is not None else "unknown"
        prompt = REPAIR_PROMPT.format(
            total=total_str,
            current_items=json.dumps(current_items, indent=2),
            raw_text=raw_text,
        )

        async for attempt in adapter_retry(max_attempts=self._max_retries):
            with attempt:
                result = await self._call_gemini(prompt, PageLineItemsSchema)

        if isinstance(result, PageLineItemsSchema):
            items = [item.model_dump(exclude_none=True) for item in result.line_items]
        else:
            parsed_schema = PageLineItemsSchema.model_validate_json(str(result))
            items = [
                item.model_dump(exclude_none=True) for item in parsed_schema.line_items
            ]

        logger.info(
            "Repair returned %d line items (original: %d)",
            len(items),
            len(current_items),
        )
        return RepairResult(line_items=items, raw_response="[repair]")

    @staticmethod
    def _schema_to_result(parsed: InvoiceExtractionSchema) -> ExtractionResult:
        """Convert a validated Pydantic schema to ExtractionResult."""
        doc_class = parsed.document_classification
        return ExtractionResult(
            invoice_info=parsed.invoice_information.model_dump(exclude_none=True),
            vendor_info=parsed.vendor_information.model_dump(exclude_none=True),
            customer_info=parsed.customer_information.model_dump(exclude_none=True),
            line_items=[
                item.model_dump(exclude_none=True) for item in parsed.line_items
            ],
            raw_response="[structured]",
            document_type=doc_class.document_type,
            is_invoice_confidence=doc_class.is_invoice_confidence,
            numeric_confidence={
                "header": (
                    parsed.numeric_confidence.model_dump(exclude_none=True)
                    if parsed.numeric_confidence
                    else {}
                )
            },
        )

    @staticmethod
    def _fallback_parse(response_text: str) -> ExtractionResult:
        """Fall back to lenient json5 parsing if Pydantic validation fails."""
        parsed = parse_llm_output(response_text)
        if not parsed or not isinstance(parsed, dict):
            logger.error(
                "Gemini response could not be parsed (type=%s, response_len=%d). "
                "Raw response (first 1000 chars): %s",
                type(parsed).__name__,
                len(response_text),
                response_text[:1000],
            )
            raise ExtractionError(
                f"Gemini returned empty or unparseable extraction result "
                f"(response_len={len(response_text)})"
            )

        # Handle both old-style ("Invoice Information") and new-style keys
        invoice_info = parsed.get("Invoice Information") or parsed.get(
            "invoice_information", {}
        )
        vendor_info = parsed.get("Vendor Information") or parsed.get(
            "vendor_information", {}
        )
        customer_info = parsed.get("Customer Information") or parsed.get(
            "customer_information", {}
        )

        doc_classification = parsed.get("document_classification", {})
        return ExtractionResult(
            invoice_info=invoice_info,
            vendor_info=vendor_info,
            customer_info=customer_info,
            line_items=parsed.get("line_items", []),
            raw_response=response_text,
            document_type=doc_classification.get("document_type", "invoice"),
            is_invoice_confidence=float(
                doc_classification.get("is_invoice_confidence", 1.0)
            ),
        )


class GeminiLlmClassifier:
    """Classifies line item descriptions into GL categories using Gemini."""

    def __init__(
        self,
        api_key: str,
        test_mode: bool = False,
        model_name: str = DEFAULT_MODEL,
        timeout: float = 90.0,
        max_retries: int = 3,
    ) -> None:
        self._test_mode = test_mode
        self._model_name = model_name
        self._timeout = timeout
        self._max_retries = max_retries
        # Skip client creation in test mode
        self._client: genai.Client | None = None
        if not test_mode:
            self._client = genai.Client(api_key=api_key)

    async def _call_gemini(self, prompt: str) -> str:
        """Single Gemini API call with timeout. Raises ProviderError on failure."""
        assert self._client is not None, "Client not available in test mode"
        try:
            result: str = await with_timeout(
                self._generate(prompt),
                timeout=self._timeout,
                operation_name="Gemini classification",
            )
            return result
        except ProviderError:
            raise
        except Exception as exc:
            raise ProviderError(f"Gemini classification failed: {exc}") from exc

    async def _generate(self, prompt: str) -> str:
        """Native async Gemini call for classification (plain JSON, no schema)."""
        assert self._client is not None
        response = await self._client.aio.models.generate_content(
            model=self._model_name,
            contents=prompt,
            config=types.GenerateContentConfig(
                temperature=0,
                thinking_config=types.ThinkingConfig(thinking_budget=0),
            ),
        )
        if response.text:
            return response.text
        raise ProviderError("Gemini classification returned empty response")

    async def classify_items(
        self, items: list[dict[str, Any]]
    ) -> dict[str, str]:
        if self._test_mode:
            logger.info("Test mode: returning stub classification")
            return _stub_classification(items)

        if not items:
            return {}

        desc_block = "\n".join(
            f"{item.get('item_code', f'ITEM-{i+1}')} : {item.get('description', '')}"
            for i, item in enumerate(items)
        )
        prompt = CLASSIFICATION_PROMPT.format(desc_block=desc_block)

        async for attempt in adapter_retry(max_attempts=self._max_retries):
            with attempt:
                response_text = await self._call_gemini(prompt)

        parsed = parse_llm_output(response_text)
        if not isinstance(parsed, dict):
            logger.warning("Classification returned non-dict; defaulting to empty")
            return {}

        return {str(k): str(v) for k, v in parsed.items()}
