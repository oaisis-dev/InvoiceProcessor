from __future__ import annotations

from unittest.mock import MagicMock

import pytest
from src.email_provider_strategy import (
    EmailProviderRegistry,
    GmailEmailProviderStrategy,
    LegacyImapEmailProviderStrategy,
    UnsupportedEmailProviderError,
)


def _make_settings() -> MagicMock:
    settings = MagicMock()
    settings.email_intake_dedupe_window_hours = 72
    settings.email_subject_filter = "Invoice Upload"
    settings.email_intake_org_id = "org-legacy"
    settings.email_intake_location_id = "loc-legacy"
    settings.email_user = "legacy@example.com"
    settings.imap_server = "imap.example.com"
    settings.smtp_server = "smtp.example.com"
    settings.smtp_port = 587
    settings.email_pass = "secret"
    return settings


def _make_account(provider: str = "google") -> dict[str, object]:
    return {
        "id": "acct-001",
        "org_id": "org-001",
        "location_id": "loc-001",
        "provider": provider,
        "email_address": "billing@example.com",
        "subject_filter": "Invoice Upload",
    }


class TestEmailProviderRegistry:
    def test_builds_runtime_from_registered_strategy(self) -> None:
        client = MagicMock()
        registry = EmailProviderRegistry(
            db_strategies=(
                GmailEmailProviderStrategy(
                    client_builder=lambda settings, repo, account: client
                ),
            )
        )

        runtime = registry.build_runtime_from_account(
            _make_settings(),
            MagicMock(),
            _make_account(),
        )

        assert runtime.provider == "google"
        assert runtime.email_client is client
        assert runtime.org_id == "org-001"
        assert runtime.location_id == "loc-001"
        assert runtime.subject_filter == "Invoice Upload"
        assert runtime.account_id == "acct-001"
        assert runtime.email_address == "billing@example.com"
        assert runtime.dedupe_window_hours == 72

    def test_raises_for_unsupported_provider(self) -> None:
        registry = EmailProviderRegistry(db_strategies=())

        with pytest.raises(UnsupportedEmailProviderError):
            registry.build_runtime_from_account(
                _make_settings(),
                MagicMock(),
                _make_account(provider="imap"),
            )

    def test_builds_legacy_runtime_from_strategy(self) -> None:
        client = MagicMock()
        registry = EmailProviderRegistry(
            legacy_strategy=LegacyImapEmailProviderStrategy(
                client_builder=lambda settings: client
            )
        )

        runtime = registry.build_legacy_runtime(_make_settings())

        assert runtime.provider == "legacy_imap"
        assert runtime.email_client is client
        assert runtime.org_id == "org-legacy"
        assert runtime.location_id == "loc-legacy"
        assert runtime.subject_filter == "Invoice Upload"
        assert runtime.account_id is None
        assert runtime.email_address == "legacy@example.com"
        assert runtime.dedupe_window_hours == 72
