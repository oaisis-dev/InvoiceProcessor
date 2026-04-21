"""Application configuration via environment variables."""

from __future__ import annotations

from functools import lru_cache

from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    # Server
    log_level: str = "INFO"
    port: int = 8080

    # Supabase
    supabase_url: str = ""
    supabase_service_key: str = ""
    supabase_bucket_name: str = ""

    # LLM
    gemini_api_key: str = ""
    llama_cloud_api_key: str = ""

    # Timeouts (seconds)
    timeout_parsing: float = 120.0
    # Gemini call timeout — 60s was tight for complex PDFs (5+ pages, many
    # line items): the 24-field dynamic schema + raw-label list can push
    # output to the 32K token cap and take ~90s to stream. 180s leaves
    # headroom; override via OCR_TIMEOUT_LLM if the worker wraps it tighter.
    timeout_llm: float = 180.0

    # Logging / observability
    service_name: str = "ocr-service"
    service_version: str = "0.1.0"
    environment: str = "development"
    region: str = ""

    # Tail sampling
    sample_rate: float = 0.05
    slow_request_threshold_ms: int = 10000
    vip_user_ids: str = ""  # comma-separated

    model_config = {"env_prefix": "OCR_", "env_file": ".env"}

    @property
    def vip_user_id_set(self) -> set[str]:
        if not self.vip_user_ids:
            return set()
        return {uid.strip() for uid in self.vip_user_ids.split(",") if uid.strip()}


@lru_cache
def get_settings() -> Settings:
    return Settings()
