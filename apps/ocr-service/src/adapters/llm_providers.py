"""Gemini client initialization (Gemini API, API-key auth).

Uses the unified `google-genai` SDK against the Gemini API with a plain
API key, so the same code path works anywhere — local dev, a self-hosted
VPS, or the workstation — with no Vertex AI, Application Default
Credentials, or GCP metadata server. Model selection happens per-call via
the model ID string passed to `client.models.generate_content(...)`.
"""

from __future__ import annotations

import logging

from google import genai

logger = logging.getLogger(__name__)

# Models ordered by cost/speed: flash first, pro as fallback.
MODELS = {
    "flash": "gemini-2.5-flash",
    "pro": "gemini-2.5-pro",
}


def create_client(api_key: str) -> genai.Client:
    """Create a Gemini API client (API-key auth; works off-GCP). Called once at startup."""
    client = genai.Client(api_key=api_key)
    logger.info("Gemini client configured (Gemini API, key-based auth)")
    return client


def model_id(model_key: str = "flash") -> str:
    """Return the canonical model ID string for generate_content calls."""
    return MODELS.get(model_key, MODELS["flash"])
