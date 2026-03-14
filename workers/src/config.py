from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    # Supabase
    supabase_url: str
    supabase_service_role_key: str

    # Google Cloud
    gcp_project_id: str = ""
    gcs_bucket_name: str = ""
    pubsub_topic: str = "invoice-processing"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"

    # Email intake (legacy IMAP — will be replaced by OAuth)
    email_user: str = ""
    email_pass: str = ""
    imap_server: str = "imap.gmail.com"
    smtp_server: str = "smtp.gmail.com"
    smtp_port: int = 587
    email_subject_filter: str = "Invoice Upload"
    email_lookback_days: int = 3
    email_intake_org_id: str = ""
    email_intake_location_id: str = ""
    email_intake_dedupe_window_hours: int = 72

    # Email OAuth
    email_token_encryption_key: str = ""
    google_oauth_client_id: str = ""
    google_oauth_client_secret: str = ""
    microsoft_oauth_client_id: str = ""
    microsoft_oauth_client_secret: str = ""
    microsoft_oauth_tenant_id: str = "common"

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
