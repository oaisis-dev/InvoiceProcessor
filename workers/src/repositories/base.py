from supabase import Client, ClientOptions, create_client


class SupabaseClientManager:
    """Manages a shared Supabase client using service_role key."""

    def __init__(self, url: str, service_role_key: str, timeout: float = 30.0) -> None:
        options = ClientOptions(postgrest_client_timeout=int(timeout))
        self._client: Client = create_client(url, service_role_key, options)

    @property
    def client(self) -> Client:
        return self._client
