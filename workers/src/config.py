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

    # Email intake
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

    # Worker config
    invoice_test_mode: bool = False
    log_level: str = "INFO"

    model_config = {"env_file": ".env", "env_file_encoding": "utf-8"}


def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
