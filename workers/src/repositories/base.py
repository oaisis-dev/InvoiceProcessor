from supabase import Client, create_client


class SupabaseClientManager:
    """Manages a shared Supabase client using service_role key."""

    def __init__(self, url: str, service_role_key: str) -> None:
        self._client: Client = create_client(url, service_role_key)

    @property
    def client(self) -> Client:
        return self._client
