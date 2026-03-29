from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    # Supabase
    supabase_url: str
    supabase_secret_key: str

    # Google Cloud
    gcp_project_id: str = ""
    gcs_bucket_name: str = ""
    pubsub_topic: str = "invoice-processing"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    gemini_model_fallback: str = "gemini-2.5-pro"

    # Smart extraction quality threshold (0–100). Passes 2–4 only trigger below this.
    extraction_quality_threshold: int = 70

    # Worker config
    invoice_test_mode: bool = False
    log_level: str = "INFO"

    # Resilience: adapter retry
    adapter_max_retries: int = 3
    adapter_retry_min_wait: float = 1.0
    adapter_retry_max_wait: float = 10.0

    # Resilience: per-call timeouts (seconds)
    timeout_gemini: float = 90.0
    timeout_vision_ocr: float = 120.0
    timeout_gcs: float = 30.0
    timeout_supabase: float = 30.0

    # Resilience: per-step timeout (seconds)
    timeout_step: float = 300.0

    # Resilience: pipeline limits
    stale_lock_minutes: int = 15

    model_config = {"env_file": ".env", "env_file_encoding": "utf-8"}


def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
