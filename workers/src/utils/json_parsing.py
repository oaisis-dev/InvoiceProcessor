import re
from typing import Any, cast

import json5

from src.utils.logging import get_logger

logger = get_logger(__name__)


def parse_llm_output(llm_response: str) -> dict[str, Any]:
    """
    Cleans and parses a Gemini LLM response formatted as a code block.

    Handles responses wrapped in ```json ... ``` or '''json ... ''' fences.
    Uses json5 for lenient parsing (trailing commas, unquoted keys, etc.).

    Adapted from backend/AI_Processing/gemini.py:83-102.

    Args:
        llm_response: Raw LLM text output.

    Returns:
        Parsed JSON as a Python dictionary, or empty dict on failure.
    """
    cleaned = re.sub(r"^(```|''')[jJ][sS][oO][nN]\s*", "", llm_response.strip())
    cleaned = re.sub(r"(```|''')$", "", cleaned.strip())
    try:
        parsed = cast(dict[str, Any], json5.loads(cleaned))
        logger.info("LLM response parsed successfully")
        return parsed
    except Exception:
        logger.exception("JSON parsing error")
        return {}
