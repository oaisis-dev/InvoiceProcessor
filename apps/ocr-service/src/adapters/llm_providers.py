"""Gemini client initialization."""

from __future__ import annotations

import logging

import google.generativeai as genai

logger = logging.getLogger(__name__)

# Models ordered by cost/speed: flash first, pro as fallback
MODELS = {
    "flash": "gemini-2.0-flash",
    "pro": "gemini-2.5-pro",
}


def configure_gemini(api_key: str) -> None:
    """Configure the Gemini SDK with the API key."""
    genai.configure(api_key=api_key)
    logger.info("Gemini SDK configured")


def get_model(model_key: str = "flash", temperature: float = 0.1) -> genai.GenerativeModel:
    """Get a Gemini GenerativeModel instance.

    Args:
        model_key: "flash" (fast/cheap) or "pro" (highest quality).
        temperature: Sampling temperature.
    """
    model_name = MODELS.get(model_key, MODELS["flash"])
    return genai.GenerativeModel(
        model_name=model_name,
        generation_config=genai.GenerationConfig(temperature=temperature),
    )
