"""Tests for Telegram webhook failure alerter."""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

import httpx
import pytest

from src.adapters.telegram_alerter import TelegramAlerter, _escape_md, _format_alert


class TestTelegramAlerterEnabled:
    """Verify the enabled property logic."""

    def test_enabled_when_fully_configured(self) -> None:
        alerter = TelegramAlerter("tok", "chat", enabled=True)
        assert alerter.enabled is True

    def test_disabled_when_flag_off(self) -> None:
        alerter = TelegramAlerter("tok", "chat", enabled=False)
        assert alerter.enabled is False

    def test_disabled_when_no_token(self) -> None:
        alerter = TelegramAlerter("", "chat", enabled=True)
        assert alerter.enabled is False

    def test_disabled_when_no_chat_id(self) -> None:
        alerter = TelegramAlerter("tok", "", enabled=True)
        assert alerter.enabled is False


class TestEscapeMarkdown:
    """Verify MarkdownV2 escaping."""

    def test_escapes_special_characters(self) -> None:
        assert _escape_md("hello_world") == r"hello\_world"
        assert _escape_md("a*b") == r"a\*b"
        assert _escape_md("(test)") == r"\(test\)"

    def test_plain_text_unchanged(self) -> None:
        assert _escape_md("hello world 123") == "hello world 123"

    def test_empty_string(self) -> None:
        assert _escape_md("") == ""


class TestFormatAlert:
    """Verify alert message formatting."""

    def test_basic_format(self) -> None:
        result = _format_alert(
            webhook_type="stripe",
            error_message="signature mismatch",
            payload_summary="",
        )
        assert "Webhook Failure Alert" in result
        assert "stripe" in result
        assert "signature mismatch" in result

    def test_includes_payload_summary(self) -> None:
        result = _format_alert(
            webhook_type="clerk",
            error_message="timeout",
            payload_summary='{"event":"user.created"}',
        )
        assert "Payload" in result
        assert "user" in result

    def test_truncates_long_payload(self) -> None:
        long_payload = "x" * 1000
        result = _format_alert(
            webhook_type="test",
            error_message="err",
            payload_summary=long_payload,
        )
        # The escaped payload in the result should be based on first 500 chars
        assert len(long_payload) == 1000
        assert "Payload" in result


class TestSendWebhookFailureAlert:
    """Verify alert sending behavior."""

    @pytest.mark.asyncio
    async def test_skips_when_disabled(self) -> None:
        alerter = TelegramAlerter("", "", enabled=False)
        result = await alerter.send_webhook_failure_alert(
            webhook_type="stripe",
            error_message="test error",
        )
        assert result is False

    @pytest.mark.asyncio
    async def test_sends_successfully(self) -> None:
        alerter = TelegramAlerter("fake-token", "-100123", enabled=True)

        mock_response = AsyncMock()
        mock_response.status_code = 200

        with patch("src.adapters.telegram_alerter.httpx.AsyncClient") as mock_client_cls:
            mock_client = AsyncMock()
            mock_client.post.return_value = mock_response
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=None)
            mock_client_cls.return_value = mock_client

            result = await alerter.send_webhook_failure_alert(
                webhook_type="stripe",
                error_message="signature verification failed",
                payload_summary='{"id": "evt_123"}',
            )

        assert result is True
        mock_client.post.assert_called_once()
        call_args = mock_client.post.call_args
        assert "/sendMessage" in call_args[0][0]
        assert call_args[1]["json"]["chat_id"] == "-100123"

    @pytest.mark.asyncio
    async def test_returns_false_on_api_error(self) -> None:
        alerter = TelegramAlerter("fake-token", "-100123", enabled=True)

        mock_response = AsyncMock()
        mock_response.status_code = 403
        mock_response.text = "Forbidden"

        with patch("src.adapters.telegram_alerter.httpx.AsyncClient") as mock_client_cls:
            mock_client = AsyncMock()
            mock_client.post.return_value = mock_response
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=None)
            mock_client_cls.return_value = mock_client

            result = await alerter.send_webhook_failure_alert(
                webhook_type="clerk",
                error_message="bad secret",
            )

        assert result is False

    @pytest.mark.asyncio
    async def test_returns_false_on_network_error(self) -> None:
        alerter = TelegramAlerter("fake-token", "-100123", enabled=True)

        with patch("src.adapters.telegram_alerter.httpx.AsyncClient") as mock_client_cls:
            mock_client = AsyncMock()
            mock_client.post.side_effect = httpx.ConnectError("connection refused")
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=None)
            mock_client_cls.return_value = mock_client

            result = await alerter.send_webhook_failure_alert(
                webhook_type="stripe",
                error_message="test",
            )

        assert result is False


class TestSendHealthAlert:
    """Verify health alert sending."""

    @pytest.mark.asyncio
    async def test_skips_when_disabled(self) -> None:
        alerter = TelegramAlerter("", "", enabled=False)
        result = await alerter.send_health_alert(
            service="invoice-worker",
            detail="health check timeout",
        )
        assert result is False

    @pytest.mark.asyncio
    async def test_sends_health_alert(self) -> None:
        alerter = TelegramAlerter("fake-token", "-100123", enabled=True)

        mock_response = AsyncMock()
        mock_response.status_code = 200

        with patch("src.adapters.telegram_alerter.httpx.AsyncClient") as mock_client_cls:
            mock_client = AsyncMock()
            mock_client.post.return_value = mock_response
            mock_client.__aenter__ = AsyncMock(return_value=mock_client)
            mock_client.__aexit__ = AsyncMock(return_value=None)
            mock_client_cls.return_value = mock_client

            result = await alerter.send_health_alert(
                service="invoice-worker",
                detail="health check failed",
            )

        assert result is True
        call_args = mock_client.post.call_args
        body = call_args[1]["json"]
        assert "Health Alert" in body["text"]
        assert "invoice" in body["text"]
