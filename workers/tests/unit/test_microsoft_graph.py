from __future__ import annotations

import base64
from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock, patch

import httpx
from src.adapters.microsoft_graph import MicrosoftGraphEmailClient


def _make_client(
    access_token: str = "access-tok",
    refresh_token: str = "refresh-tok",
    token_expires_at: datetime | None = None,
    on_token_refresh: MagicMock | None = None,
) -> MicrosoftGraphEmailClient:
    if token_expires_at is None:
        token_expires_at = datetime.now(UTC) + timedelta(hours=1)

    return MicrosoftGraphEmailClient(
        access_token=access_token,
        refresh_token=refresh_token,
        client_id="client-id",
        client_secret="client-secret",
        tenant_id="common",
        token_expires_at=token_expires_at,
        on_token_refresh=on_token_refresh,
    )


def _encoded(content: bytes) -> str:
    return base64.b64encode(content).decode("ascii")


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

    @patch("src.adapters.microsoft_graph.httpx.post")
    def test_connect_refreshes_expired_token(self, mock_post: MagicMock) -> None:
        mock_post.return_value = MagicMock(
            json=lambda: {"access_token": "new-token", "expires_in": 3600},
            raise_for_status=lambda: None,
        )
        client = _make_client(token_expires_at=datetime.now(UTC) - timedelta(hours=1))

        client.connect()

        mock_post.assert_called_once()
        assert client._access_token == "new-token"


class TestTokenRefresh:
    @patch("src.adapters.microsoft_graph.httpx.post")
    def test_refresh_calls_callback(self, mock_post: MagicMock) -> None:
        mock_post.return_value = MagicMock(
            json=lambda: {
                "access_token": "new-access",
                "refresh_token": "new-refresh",
                "expires_in": 7200,
            },
            raise_for_status=lambda: None,
        )
        callback = MagicMock()
        client = _make_client(
            token_expires_at=datetime.now(UTC) - timedelta(hours=1),
            on_token_refresh=callback,
        )

        client._refresh_access_token()

        callback.assert_called_once()
        assert client._refresh_token == "new-refresh"


class TestFetchInvoiceEmails:
    def test_extracts_pdf_attachments_from_matching_messages(self) -> None:
        client = _make_client()
        client.connect()

        list_response = {
            "value": [
                {
                    "id": "msg-1",
                    "internetMessageId": "<msg-1@example.com>",
                    "subject": "Invoice Upload - ACME",
                    "from": {"emailAddress": {"address": "vendor@example.com"}},
                    "hasAttachments": True,
                }
            ]
        }
        attachment_response = {
            "value": [
                {
                    "name": "invoice.pdf",
                    "contentType": "application/pdf",
                    "contentBytes": _encoded(b"%PDF-1.4 invoice"),
                }
            ]
        }

        with patch.object(
            client,
            "_api_get",
            side_effect=[list_response, attachment_response],
        ):
            result = client.fetch_invoice_emails("Invoice Upload", 3)

        assert len(result) == 1
        assert result[0].message_id == "<msg-1@example.com>"
        assert result[0].attachments[0].filename == "invoice.pdf"
        client.disconnect()

    def test_non_matching_subjects_are_skipped(self) -> None:
        client = _make_client()
        client.connect()

        with patch.object(
            client,
            "_api_get",
            return_value={
                "value": [
                    {
                        "id": "msg-1",
                        "internetMessageId": "<msg-1@example.com>",
                        "subject": "Status report",
                        "from": {"emailAddress": {"address": "vendor@example.com"}},
                        "hasAttachments": True,
                    }
                ]
            },
        ):
            result = client.fetch_invoice_emails("Invoice Upload", 3)

        assert result == []
        client.disconnect()


class TestMarkAsRead:
    def test_mark_as_read_success(self) -> None:
        client = _make_client()
        client.connect()

        with patch.object(client, "_api_patch", return_value={}):
            assert client.mark_as_read("msg-1") is True

        client.disconnect()

    def test_mark_as_read_failure(self) -> None:
        client = _make_client()
        client.connect()

        with patch.object(
            client,
            "_api_patch",
            side_effect=httpx.HTTPStatusError(
                "500", request=MagicMock(), response=MagicMock()
            ),
        ):
            assert client.mark_as_read("msg-1") is False

        client.disconnect()
