"""Document parsing via LlamaParse — cloud AI parser for complex/scanned documents."""

from __future__ import annotations

import asyncio
import logging
import tempfile

from llama_parse import LlamaParse

from src.parsing.unstructured_parser import ParseResult, Table

logger = logging.getLogger(__name__)


class LlamaParseParser:
    """Wraps LlamaParse for hi_res and ocr_only strategies."""

    def __init__(self, api_key: str, timeout: float = 120.0) -> None:
        self._api_key = api_key
        self._timeout = timeout

    async def parse(self, pdf_bytes: bytes, strategy: str = "hi_res") -> ParseResult:
        """Parse PDF bytes using LlamaParse cloud API.

        Args:
            pdf_bytes: Raw PDF file content.
            strategy: "hi_res" or "ocr_only" — both use LlamaParse's AI parsing.
        """
        parser = LlamaParse(
            api_key=self._api_key,
            result_type="markdown",
            num_workers=1,
            language="en",
        )

        with tempfile.NamedTemporaryFile(suffix=".pdf", delete=True) as tmp:
            tmp.write(pdf_bytes)
            tmp.flush()

            documents = await asyncio.wait_for(
                parser.aload_data(tmp.name),
                timeout=self._timeout,
            )

        if not documents:
            logger.warning("LlamaParse returned no documents")
            return ParseResult(raw_text="", page_count=0)

        raw_text = "\n\n".join(doc.text for doc in documents if doc.text)

        # Extract tables from markdown (lines between | pipes)
        tables: list[Table] = []
        current_table_lines: list[str] = []
        for line in raw_text.split("\n"):
            if line.strip().startswith("|"):
                current_table_lines.append(line)
            elif current_table_lines:
                tables.append(Table(html="\n".join(current_table_lines), page=0))
                current_table_lines = []
        if current_table_lines:
            tables.append(Table(html="\n".join(current_table_lines), page=0))

        page_count = len(documents)

        logger.info(
            "Parsed %d pages, %d tables via LlamaParse (strategy=%s)",
            page_count,
            len(tables),
            strategy,
        )

        return ParseResult(
            raw_text=raw_text,
            tables=tables,
            page_count=page_count,
            elements=[{"type": "LlamaParseDocument", "text": doc.text, "page": i + 1}
                      for i, doc in enumerate(documents)],
        )
