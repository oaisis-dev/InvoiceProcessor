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

    # LLM. Gemini is reached via the Gemini API using an API key, so the same
    # code runs anywhere (VPS / workstation / local) — no Vertex, ADC, or GCP
    # metadata server required. `gcp_project`/`gcp_location` are retained only
    # for reference and are no longer used at runtime.
    gemini_api_key: str = ""
    gcp_project: str = ""
    gcp_location: str = "us-central1"
    llama_cloud_api_key: str = ""

    # Extraction
    max_passes: int = 4
    quality_threshold: int = 70

    # Timeouts (seconds)
    timeout_parsing: float = 120.0
    # Vertex Gemini 2.5 Pro multimodal calls on multi-page PDFs routinely
    # complete in the 30-90s range with occasional spikes. The previous 60s
    # threshold tripped intermittently on healthy responses, surfacing as
    # blank invoices in the dashboard. 180s gives the cloud path enough
    # headroom while still aborting genuinely stuck calls before Cloud Run's
    # request timeout.
    timeout_llm: float = 180.0

    # Gemini model selection. Pro gives better extraction accuracy; Flash is
    # cheaper and faster. Accepts "pro" or "flash" — see
    # adapters/llm_providers.py::MODELS. Vertex quotas are per-project and
    # generally well above the old free-tier API limits.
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
