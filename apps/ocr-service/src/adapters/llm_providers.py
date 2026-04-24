"""Gemini client initialization.

Migrated from the deprecated `google-generativeai` package to the unified
`google-genai` SDK. The new SDK replaces the stateless `configure() +
GenerativeModel()` pattern with an explicit `Client` instance. Model
selection moves from instantiating a `GenerativeModel` object to passing
the model ID string on every `client.models.generate_content(...)` call.
The new SDK also has native async support (`client.aio.models...`) so
the old `asyncio.to_thread(model.generate_content, ...)` pattern is gone
from the engine.
"""

from __future__ import annotations

import logging

from google import genai

logger = logging.getLogger(__name__)

# Models ordered by cost/speed: flash first, pro as fallback.
MODELS = {
    "flash": "gemini-2.0-flash",
    "pro": "gemini-2.5-pro",
}


def create_client(api_key: str) -> genai.Client:
    """Create a Gemini client. Called once at startup."""
    client = genai.Client(api_key=api_key)
    logger.info("Gemini client configured")
    return client


def model_id(model_key: str = "flash") -> str:
    """Return the canonical model ID string for generate_content calls."""
    return MODELS.get(model_key, MODELS["flash"])
