"""Unit tests for the Gmail API email client adapter."""

from __future__ import annotations

import base64
from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock, patch

import httpx
import pytest
from src.adapters.gmail_api import (
    GmailApiEmailClient,
)

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _b64url(data: bytes) -> str:
    """Base64url-encode bytes (the way Gmail API returns attachment data)."""
    return base64.urlsafe_b64encode(data).decode("ascii")


def _make_message_response(
    message_id: str = "msg-1",
    rfc_message_id: str = "<test@example.com>",
    from_header: str = "Vendor <vendor@example.com>",
    subject: str = "Invoice Upload",
    pdf_filename: str = "invoice.pdf",
    pdf_content: bytes = b"%PDF-1.4 test",
    attachment_id: str | None = None,
) -> dict:
    """Build a realistic Gmail API messages.get response."""
    body: dict = {}
    if attachment_id:
        body = {"attachmentId": attachment_id, "size": len(pdf_content)}
    else:
        body = {"data": _b64url(pdf_content), "size": len(pdf_content)}

    return {
        "id": message_id,
        "threadId": "thread-1",
        "payload": {
            "headers": [
                {"name": "Message-ID", "value": rfc_message_id},
                {"name": "From", "value": from_header},
                {"name": "Subject", "value": subject},
            ],
            "parts": [
                {
                    "mimeType": "text/plain",
                    "body": {"data": _b64url(b"email body text"), "size": 14},
                },
                {
                    "filename": pdf_filename,
                    "mimeType": "application/pdf",
                    "body": body,
                },
            ],
        },
    }


def _make_client(
    access_token: str = "access-tok",
    refresh_token: str = "refresh-tok",
    token_expires_at: datetime | None = None,
    on_token_refresh: MagicMock | None = None,
) -> GmailApiEmailClient:
    """Create a GmailApiEmailClient with sensible test defaults."""
    if token_expires_at is None:
        token_expires_at = datetime.now(UTC) + timedelta(hours=1)

    return GmailApiEmailClient(
        access_token=access_token,
        refresh_token=refresh_token,
        client_id="client-id",
        client_secret="client-secret",
        token_expires_at=token_expires_at,
        on_token_refresh=on_token_refresh,
    )


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------


class TestConnectAndDisconnect:
    def test_connect_creates_http_client(self) -> None:
        client = _make_client()
        client.connect()
        assert client._http is not None
        client.disconnect()

    def test_disconnect_closes_http_client(self) -> None:
        client = _make_client()
        client.connect()
        client.disconnect()
        assert client._http is None

    def test_disconnect_idempotent(self) -> None:
        client = _make_client()
        client.disconnect()  # no-op when not connected
        assert client._http is None

    @patch("src.adapters.gmail_api.httpx.post")
    def test_connect_refreshes_expired_token(self, mock_post: MagicMock) -> None:
        mock_post.return_value = MagicMock(
            status_code=200,
            json=lambda: {"access_token": "new-tok", "expires_in": 3600},
            raise_for_status=lambda: None,
        )
        expired = datetime.now(UTC) - timedelta(hours=1)
        client = _make_client(token_expires_at=expired)
        client.connect()

        mock_post.assert_called_once()
        assert client._access_token == "new-tok"
        client.disconnect()


class TestTokenRefresh:
    @patch("src.adapters.gmail_api.httpx.post")
    def test_refresh_updates_tokens(self, mock_post: MagicMock) -> None:
        mock_post.return_value = MagicMock(
            status_code=200,
            json=lambda: {
                "access_token": "new-access",
                "refresh_token": "new-refresh",
                "expires_in": 7200,
            },
            raise_for_status=lambda: None,
        )
        client = _make_client(token_expires_at=datetime.now(UTC) - timedelta(hours=1))
        client._refresh_access_token()

        assert client._access_token == "new-access"
        assert client._refresh_token == "new-refresh"
        assert client._token_expires_at is not None

    @patch("src.adapters.gmail_api.httpx.post")
    def test_refresh_calls_callback(self, mock_post: MagicMock) -> None:
        mock_post.return_value = MagicMock(
            status_code=200,
            json=lambda: {"access_token": "cb-tok", "expires_in": 3600},
            raise_for_status=lambda: None,
        )
        callback = MagicMock()
        client = _make_client(
            token_expires_at=datetime.now(UTC) - timedelta(hours=1),
            on_token_refresh=callback,
        )
        client._refresh_access_token()

        callback.assert_called_once()
        args = callback.call_args[0]
        assert args[0] == "cb-tok"  # new access token
        assert isinstance(args[2], datetime)  # new expiry

    @patch("src.adapters.gmail_api.httpx.post")
    def test_refresh_keeps_old_refresh_token_when_not_rotated(
        self, mock_post: MagicMock
    ) -> None:
        mock_post.return_value = MagicMock(
            status_code=200,
            json=lambda: {"access_token": "new-access", "expires_in": 3600},
            raise_for_status=lambda: None,
        )
        client = _make_client(
            refresh_token="old-refresh",
            token_expires_at=datetime.now(UTC) - timedelta(hours=1),
        )
        client._refresh_access_token()

        assert client._refresh_token == "old-refresh"

    def test_token_expired_when_none(self) -> None:
        client = _make_client()
        client._token_expires_at = None
        assert client._is_token_expired() is True

    def test_token_not_expired_when_future(self) -> None:
        client = _make_client(
            token_expires_at=datetime.now(UTC) + timedelta(hours=1)
        )
        assert client._is_token_expired() is False

    def test_token_expired_within_buffer(self) -> None:
        # Expires in 2 minutes — within the 5-minute buffer
        client = _make_client(
            token_expires_at=datetime.now(UTC) + timedelta(seconds=120)
        )
        assert client._is_token_expired() is True


class TestFetchInvoiceEmails:
    def test_no_messages_returns_empty(self) -> None:
        client = _make_client()
        client.connect()

        with patch.object(client, "_api_get", return_value={}):
            result = client.fetch_invoice_emails(["invoice"], 3)

        assert result == []
        client.disconnect()

    def test_single_message_with_inline_pdf(self) -> None:
        client = _make_client()
        client.connect()

        pdf_content = b"%PDF-1.4 inline test"
        list_response = {"messages": [{"id": "msg-1", "threadId": "t-1"}]}
        msg_response = _make_message_response(
            pdf_content=pdf_content, attachment_id=None
        )

        with patch.object(
            client, "_api_get", side_effect=[list_response, msg_response]
        ):
            result = client.fetch_invoice_emails(["invoice"], 3)

        assert len(result) == 1
        assert result[0].message_id == "<test@example.com>"
        assert result[0].from_email == "vendor@example.com"
        assert result[0].uid == "msg-1"
        assert len(result[0].attachments) == 1
        assert result[0].attachments[0].filename == "invoice.pdf"
        assert result[0].attachments[0].content == pdf_content
        client.disconnect()

    def test_message_with_separate_attachment(self) -> None:
        client = _make_client()
        client.connect()

        pdf_content = b"%PDF-1.4 separate"
        list_response = {"messages": [{"id": "msg-2", "threadId": "t-2"}]}
        msg_response = _make_message_response(
            message_id="msg-2", attachment_id="att-123", pdf_content=pdf_content
        )
        att_response = {"data": _b64url(pdf_content), "size": len(pdf_content)}

        with patch.object(
            client,
            "_api_get",
            side_effect=[list_response, msg_response, att_response],
        ):
            result = client.fetch_invoice_emails(["invoice"], 3)

        assert len(result) == 1
        assert result[0].attachments[0].content == pdf_content
        client.disconnect()

    def test_message_without_pdf_skipped(self) -> None:
        client = _make_client()
        client.connect()

        list_response = {"messages": [{"id": "msg-3", "threadId": "t-3"}]}
        msg_response = {
            "id": "msg-3",
            "payload": {
                "headers": [
                    {"name": "Message-ID", "value": "<no-pdf@x.com>"},
                    {"name": "From", "value": "x@x.com"},
                    {"name": "Subject", "value": "Invoice Upload"},
                ],
                "parts": [
                    {
                        "mimeType": "text/plain",
                        "body": {"data": _b64url(b"text"), "size": 4},
                    },
                ],
            },
        }

        with patch.object(
            client, "_api_get", side_effect=[list_response, msg_response]
        ):
            result = client.fetch_invoice_emails(["invoice"], 3)

        assert result == []
        client.disconnect()

    def test_pagination(self) -> None:
        client = _make_client()
        client.connect()

        page1 = {
            "messages": [{"id": "msg-a", "threadId": "t-a"}],
            "nextPageToken": "page2",
        }
        page2 = {"messages": [{"id": "msg-b", "threadId": "t-b"}]}
        msg_a = _make_message_response(message_id="msg-a")
        msg_b = _make_message_response(
            message_id="msg-b", rfc_message_id="<b@x.com>"
        )

        with patch.object(
            client, "_api_get", side_effect=[page1, page2, msg_a, msg_b]
        ):
            result = client.fetch_invoice_emails(["invoice"], 3)

        assert len(result) == 2
        client.disconnect()

    def test_raises_when_not_connected(self) -> None:
        client = _make_client()
        with pytest.raises(RuntimeError, match="Not connected"):
            client.fetch_invoice_emails(["invoice"], 3)


class TestMarkAsRead:
    def test_mark_as_read_success(self) -> None:
        client = _make_client()
        client.connect()

        with patch.object(client, "_api_post", return_value={}):
            result = client.mark_as_read("msg-1")

        assert result is True
        client.disconnect()

    def test_mark_as_read_failure(self) -> None:
        client = _make_client()
        client.connect()

        with patch.object(
            client, "_api_post", side_effect=httpx.HTTPStatusError(
                "500", request=MagicMock(), response=MagicMock()
            )
        ):
            result = client.mark_as_read("msg-1")

        assert result is False
        client.disconnect()

    def test_raises_when_not_connected(self) -> None:
        client = _make_client()
        with pytest.raises(RuntimeError, match="Not connected"):
            client.mark_as_read("msg-1")


class TestSendReply:
    def test_send_reply_raises(self) -> None:
        client = _make_client()
        with pytest.raises(NotImplementedError):
            client.send_reply("to@x.com", "Re: test", "body")


class TestApiRetryOn401:
    def test_api_get_retries_on_401(self) -> None:
        client = _make_client()
        client.connect()

        ok_response = MagicMock(
            status_code=200,
            json=lambda: {"result": "ok"},
            raise_for_status=lambda: None,
        )
        unauthorized = MagicMock(status_code=401)
        assert client._http is not None
        client._http.get = MagicMock(side_effect=[unauthorized, ok_response])  # type: ignore[assignment]

        with patch.object(client, "_refresh_access_token"):
            result = client._api_get("/test")

        assert result == {"result": "ok"}
        client.disconnect()

    def test_api_post_retries_on_401(self) -> None:
        client = _make_client()
        client.connect()

        ok_response = MagicMock(
            status_code=200,
            json=lambda: {"result": "ok"},
            raise_for_status=lambda: None,
        )
        unauthorized = MagicMock(status_code=401)
        assert client._http is not None
        client._http.post = MagicMock(side_effect=[unauthorized, ok_response])  # type: ignore[assignment]

        with patch.object(client, "_refresh_access_token"):
            result = client._api_post("/test", json={"a": 1})

        assert result == {"result": "ok"}
        client.disconnect()


class TestApiRetryOn429:
    def test_retries_on_429_then_succeeds(self) -> None:
        client = _make_client()
        client.connect()

        rate_limited = MagicMock(
            status_code=429,
            headers={"Retry-After": "1"},
        )
        ok_response = MagicMock(
            status_code=200,
            json=lambda: {"result": "ok"},
            raise_for_status=lambda: None,
        )
        assert client._http is not None
        client._http.get = MagicMock(side_effect=[rate_limited, ok_response])  # type: ignore[assignment]

        with patch("src.adapters.gmail_api.time.sleep"):
            result = client._api_get("/test")

        assert result == {"result": "ok"}
        assert client._http.get.call_count == 2  # type: ignore[union-attr]
        client.disconnect()

    def test_exhausts_retries_and_raises(self) -> None:
        client = _make_client()
        client.connect()

        rate_limited = MagicMock(
            status_code=429,
            headers={"Retry-After": "1"},
            raise_for_status=MagicMock(
                side_effect=httpx.HTTPStatusError(
                    "429", request=MagicMock(), response=MagicMock()
                )
            ),
        )
        assert client._http is not None
        # 1 initial + 3 retries = 4 calls, all 429
        client._http.get = MagicMock(return_value=rate_limited)  # type: ignore[assignment]

        with patch("src.adapters.gmail_api.time.sleep"):
            with pytest.raises(httpx.HTTPStatusError):
                client._api_get("/test")

        assert client._http.get.call_count == 1 + 3  # type: ignore[union-attr]
        client.disconnect()

    def test_uses_backoff_when_no_retry_after_header(self) -> None:
        client = _make_client()
        client.connect()

        rate_limited = MagicMock(
            status_code=429,
            headers={},  # no Retry-After
        )
        ok_response = MagicMock(
            status_code=200,
            json=lambda: {"result": "ok"},
            raise_for_status=lambda: None,
        )
        assert client._http is not None
        client._http.get = MagicMock(side_effect=[rate_limited, ok_response])  # type: ignore[assignment]

        with patch("src.adapters.gmail_api.time.sleep") as mock_sleep:
            client._api_get("/test")

        # Should sleep with RATE_LIMIT_INITIAL_BACKOFF_SECS (2.0)
        mock_sleep.assert_called_once_with(2.0)
        client.disconnect()

    def test_post_retries_on_429(self) -> None:
        client = _make_client()
        client.connect()

        rate_limited = MagicMock(
            status_code=429,
            headers={"Retry-After": "1"},
        )
        ok_response = MagicMock(
            status_code=200,
            json=lambda: {"result": "ok"},
            raise_for_status=lambda: None,
        )
        assert client._http is not None
        client._http.post = MagicMock(side_effect=[rate_limited, ok_response])  # type: ignore[assignment]

        with patch("src.adapters.gmail_api.time.sleep"):
            result = client._api_post("/test", json={"a": 1})

        assert result == {"result": "ok"}
        client.disconnect()

    def test_invalid_retry_after_falls_back_to_backoff(self) -> None:
        client = _make_client()
        client.connect()

        rate_limited = MagicMock(
            status_code=429,
            headers={"Retry-After": "Thu, 01 Dec 2025 16:00:00 GMT"},
        )
        ok_response = MagicMock(
            status_code=200,
            json=lambda: {"result": "ok"},
            raise_for_status=lambda: None,
        )
        assert client._http is not None
        client._http.get = MagicMock(side_effect=[rate_limited, ok_response])  # type: ignore[assignment]

        with patch("src.adapters.gmail_api.time.sleep") as mock_sleep:
            client._api_get("/test")

        # Falls back to RATE_LIMIT_INITIAL_BACKOFF_SECS
        mock_sleep.assert_called_once_with(2.0)
        client.disconnect()


class TestNestedMultipartAttachments:
    def test_nested_parts_extracts_pdf(self) -> None:
        """PDF buried inside multipart/mixed → multipart/alternative → part."""
        client = _make_client()
        client.connect()

        pdf_content = b"%PDF-1.4 nested"
        list_response = {"messages": [{"id": "msg-n", "threadId": "t-n"}]}
        msg_response = {
            "id": "msg-n",
            "payload": {
                "headers": [
                    {"name": "Message-ID", "value": "<nested@x.com>"},
                    {"name": "From", "value": "v@x.com"},
                    {"name": "Subject", "value": "Invoice Upload"},
                ],
                "parts": [
                    {
                        "mimeType": "multipart/alternative",
                        "parts": [
                            {
                                "mimeType": "text/plain",
                                "body": {"data": _b64url(b"text"), "size": 4},
                            },
                        ],
                    },
                    {
                        "filename": "deep.pdf",
                        "mimeType": "application/pdf",
                        "body": {
                            "data": _b64url(pdf_content),
                            "size": len(pdf_content),
                        },
                    },
                ],
            },
        }

        with patch.object(
            client, "_api_get", side_effect=[list_response, msg_response]
        ):
            result = client.fetch_invoice_emails(["invoice"], 3)

        assert len(result) == 1
        assert result[0].attachments[0].filename == "deep.pdf"
        assert result[0].attachments[0].content == pdf_content
        client.disconnect()
