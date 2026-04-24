"""Application configuration via environment variables."""

from __future__ import annotations

from functools import lru_cache

from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    # Server
    log_level: str = "INFO"
    port: int = 8081

    # Supabase
    supabase_url: str = ""
    supabase_service_key: str = ""
    supabase_bucket_name: str = ""

    # LLM
    gemini_api_key: str = ""
    llama_cloud_api_key: str = ""

    # Extraction
    max_passes: int = 4
    quality_threshold: int = 70

    # Timeouts (seconds)
    timeout_parsing: float = 120.0
    timeout_llm: float = 60.0

    # Gemini model selection. Pro (default) gives better extraction accuracy
    # but is painfully rate-limited on the free tier (2 RPM); Flash has 10 RPM
    # and usually responds well under the 60s timeout. Production paid keys
    # should stay on "pro"; local dev / free-tier setups should flip to "flash".
    # Accepts "pro" or "flash" — see adapters/llm_providers.py::MODELS.
    extraction_model: str = "pro"
    segmentation_model: str = "pro"
    pass2_model: str = "flash"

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
