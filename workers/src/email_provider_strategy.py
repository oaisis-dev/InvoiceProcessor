from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Protocol

from shared.repositories.email_account_repo import EmailAccountRepository

from src.adapters.gmail_api import GmailApiEmailClient
from src.adapters.imap_email import ImapEmailClient
from src.adapters.microsoft_graph import MicrosoftGraphEmailClient
from src.config import Settings
from src.ports.email_client import EmailClient
from src.utils.token_encryption import decrypt_token, encrypt_token


@dataclass(frozen=True)
class EmailIntakeRuntime:
    provider: str
    email_client: EmailClient
    org_id: str
    location_id: str
    subject_filter: str
    dedupe_window_hours: int
    account_id: str | None
    email_address: str


class UnsupportedEmailProviderError(ValueError):
    """Raised when the registry cannot resolve a configured provider."""


def _parse_token_expiry(value: str | None) -> datetime | None:
    if not value:
        return None
    return datetime.fromisoformat(value)


def build_gmail_email_client(
    settings: Settings,
    account_repo: EmailAccountRepository,
    account: dict[str, Any],
) -> GmailApiEmailClient:
    """Decrypt tokens and build a Gmail API client for a DB account row."""
    account_id = str(account["id"])
    encryption_key = settings.email_token_encryption_key

    access_token = decrypt_token(account["access_token_encrypted"], encryption_key)
    refresh_token = decrypt_token(account["refresh_token_encrypted"], encryption_key)
    token_expires_at = _parse_token_expiry(account.get("token_expires_at"))

    def on_token_refresh(
        new_access: str, new_refresh: str, new_expires: datetime
    ) -> None:
        account_repo.update_tokens(
            account_id=account_id,
            access_token_encrypted=encrypt_token(new_access, encryption_key),
            refresh_token_encrypted=encrypt_token(new_refresh, encryption_key),
            token_expires_at=new_expires.astimezone(UTC).isoformat(),
        )

    return GmailApiEmailClient(
        access_token=access_token,
        refresh_token=refresh_token,
        client_id=settings.google_oauth_client_id,
        client_secret=settings.google_oauth_client_secret,
        token_expires_at=token_expires_at,
        on_token_refresh=on_token_refresh,
    )


def build_microsoft_email_client(
    settings: Settings,
    account_repo: EmailAccountRepository,
    account: dict[str, Any],
) -> MicrosoftGraphEmailClient:
    """Decrypt tokens and build a Microsoft Graph client for a DB account row."""
    account_id = str(account["id"])
    encryption_key = settings.email_token_encryption_key

    access_token = decrypt_token(account["access_token_encrypted"], encryption_key)
    refresh_token = decrypt_token(account["refresh_token_encrypted"], encryption_key)
    token_expires_at = _parse_token_expiry(account.get("token_expires_at"))

    def on_token_refresh(
        new_access: str, new_refresh: str, new_expires: datetime
    ) -> None:
        account_repo.update_tokens(
            account_id=account_id,
            access_token_encrypted=encrypt_token(new_access, encryption_key),
            refresh_token_encrypted=encrypt_token(new_refresh, encryption_key),
            token_expires_at=new_expires.astimezone(UTC).isoformat(),
        )

    return MicrosoftGraphEmailClient(
        access_token=access_token,
        refresh_token=refresh_token,
        client_id=settings.microsoft_oauth_client_id,
        client_secret=settings.microsoft_oauth_client_secret,
        tenant_id=settings.microsoft_oauth_tenant_id,
        token_expires_at=token_expires_at,
        on_token_refresh=on_token_refresh,
    )


def build_legacy_imap_client(settings: Settings) -> ImapEmailClient:
    return ImapEmailClient(
        imap_server=settings.imap_server,
        smtp_server=settings.smtp_server,
        smtp_port=settings.smtp_port,
        username=settings.email_user,
        password=settings.email_pass,
    )


class AccountEmailProviderStrategy(Protocol):
    provider_key: str

    def build_runtime(
        self,
        settings: Settings,
        account_repo: EmailAccountRepository,
        account: dict[str, Any],
    ) -> EmailIntakeRuntime: ...


class GmailEmailProviderStrategy:
    provider_key = "google"

    def __init__(
        self,
        client_builder: Callable[
            [Settings, EmailAccountRepository, dict[str, Any]], EmailClient
        ] = build_gmail_email_client,
    ) -> None:
        self._client_builder = client_builder

    def build_runtime(
        self,
        settings: Settings,
        account_repo: EmailAccountRepository,
        account: dict[str, Any],
    ) -> EmailIntakeRuntime:
        return EmailIntakeRuntime(
            provider=self.provider_key,
            email_client=self._client_builder(settings, account_repo, account),
            org_id=str(account["org_id"]),
            location_id=str(account.get("location_id") or ""),
            subject_filter=str(account.get("subject_filter") or "Invoice Upload"),
            dedupe_window_hours=settings.email_intake_dedupe_window_hours,
            account_id=str(account["id"]),
            email_address=str(account.get("email_address") or ""),
        )


class MicrosoftGraphEmailProviderStrategy:
    provider_key = "microsoft"

    def __init__(
        self,
        client_builder: Callable[
            [Settings, EmailAccountRepository, dict[str, Any]], EmailClient
        ] = build_microsoft_email_client,
    ) -> None:
        self._client_builder = client_builder

    def build_runtime(
        self,
        settings: Settings,
        account_repo: EmailAccountRepository,
        account: dict[str, Any],
    ) -> EmailIntakeRuntime:
        return EmailIntakeRuntime(
            provider=self.provider_key,
            email_client=self._client_builder(settings, account_repo, account),
            org_id=str(account["org_id"]),
            location_id=str(account.get("location_id") or ""),
            subject_filter=str(account.get("subject_filter") or "Invoice Upload"),
            dedupe_window_hours=settings.email_intake_dedupe_window_hours,
            account_id=str(account["id"]),
            email_address=str(account.get("email_address") or ""),
        )


class LegacyImapEmailProviderStrategy:
    provider_key = "legacy_imap"

    def __init__(
        self,
        client_builder: Callable[[Settings], EmailClient] = build_legacy_imap_client,
    ) -> None:
        self._client_builder = client_builder

    def build_runtime(self, settings: Settings) -> EmailIntakeRuntime:
        if not settings.email_intake_org_id or not settings.email_intake_location_id:
            raise ValueError(
                "email_intake_org_id and email_intake_location_id are required."
            )

        return EmailIntakeRuntime(
            provider=self.provider_key,
            email_client=self._client_builder(settings),
            org_id=settings.email_intake_org_id,
            location_id=settings.email_intake_location_id,
            subject_filter=settings.email_subject_filter,
            dedupe_window_hours=settings.email_intake_dedupe_window_hours,
            account_id=None,
            email_address=settings.email_user,
        )


class EmailProviderRegistry:
    def __init__(
        self,
        db_strategies: Sequence[AccountEmailProviderStrategy] | None = None,
        legacy_strategy: LegacyImapEmailProviderStrategy | None = None,
    ) -> None:
        strategies = db_strategies or (
            GmailEmailProviderStrategy(),
            MicrosoftGraphEmailProviderStrategy(),
        )
        self._db_strategies = {strategy.provider_key: strategy for strategy in strategies}
        self._legacy_strategy = legacy_strategy or LegacyImapEmailProviderStrategy()

    def build_runtime_from_account(
        self,
        settings: Settings,
        account_repo: EmailAccountRepository,
        account: dict[str, Any],
    ) -> EmailIntakeRuntime:
        provider = str(account.get("provider") or "").strip().lower()
        strategy = self._db_strategies.get(provider)
        if strategy is None:
            raise UnsupportedEmailProviderError(f"Unsupported provider {provider!r}")
        return strategy.build_runtime(settings, account_repo, account)

    def build_legacy_runtime(self, settings: Settings) -> EmailIntakeRuntime:
        return self._legacy_strategy.build_runtime(settings)
