from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    """MCP server configuration — all from environment variables."""

    supabase_url: str
    supabase_service_role_key: str
    port: int = 8080
    log_level: str = "INFO"

    model_config = {"env_prefix": ""}


settings = Settings()  # type: ignore[call-arg]
