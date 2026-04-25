"""Gemini client initialization (Vertex AI mode).

Uses the unified `google-genai` SDK pointed at Vertex AI. Auth is via
Application Default Credentials — no API key — so the same code path
works for local dev (gcloud ADC), CI (workload identity), and Cloud Run
(runtime service account). Model selection happens per-call via the
model ID string passed to `client.models.generate_content(...)`.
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


def create_client(project: str, location: str) -> genai.Client:
    """Create a Vertex-backed Gemini client. Called once at startup."""
    client = genai.Client(vertexai=True, project=project, location=location)
    logger.info("Gemini client configured (Vertex project=%s location=%s)", project, location)
    return client


def model_id(model_key: str = "flash") -> str:
    """Return the canonical model ID string for generate_content calls."""
    return MODELS.get(model_key, MODELS["flash"])
