"""Microsoft Graph email client using OAuth 2.0 tokens."""

from __future__ import annotations

import base64
from collections.abc import Callable, Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx

from src.ports.email_client import EmailAttachment, InvoiceEmail
from src.utils.logging import get_logger

logger = get_logger(__name__)

GRAPH_API_BASE = "https://graph.microsoft.com/v1.0"
TOKEN_EXPIRY_BUFFER_SECS = 300


class MicrosoftGraphEmailClient:
    """Email client adapter backed by Microsoft Graph."""

    def __init__(
        self,
        access_token: str,
        refresh_token: str,
        client_id: str,
        client_secret: str,
        tenant_id: str,
        token_expires_at: datetime | None = None,
        on_token_refresh: Callable[[str, str, datetime], None] | None = None,
    ) -> None:
        self._access_token = access_token
        self._refresh_token = refresh_token
        self._client_id = client_id
        self._client_secret = client_secret
        self._tenant_id = tenant_id
        self._token_expires_at = token_expires_at
        self._on_token_refresh = on_token_refresh
        self._http: httpx.Client | None = None

    def connect(self) -> None:
        self._http = httpx.Client(timeout=30.0)
        if self._is_token_expired():
            self._refresh_access_token()

    def fetch_invoice_emails(
        self, subject_keywords: Sequence[str], since_days: int
    ) -> list[InvoiceEmail]:
        if self._http is None:
            raise RuntimeError("Not connected - call connect() first")

        since_iso = (
            datetime.now(UTC) - timedelta(days=since_days)
        ).strftime("%Y-%m-%dT%H:%M:%SZ")
        params = {
            "$top": "50",
            "$select": "id,internetMessageId,subject,from,hasAttachments,receivedDateTime",
            "$filter": f"receivedDateTime ge {since_iso} and hasAttachments eq true",
        }

        messages: list[dict[str, Any]] = []
        next_url: str | None = f"{GRAPH_API_BASE}/me/mailFolders/inbox/messages"
        next_params: dict[str, str] | None = params

        while next_url:
            payload = self._api_get(next_url, params=next_params)
            messages.extend(payload.get("value", []))
            next_url = payload.get("@odata.nextLink")
            next_params = None

        normalized_keywords = [
            keyword.strip().lower() for keyword in subject_keywords if keyword.strip()
        ]
        results: list[InvoiceEmail] = []
        for message in messages:
            subject = str(message.get("subject", ""))
            normalized_subject = subject.strip().lower()
            if normalized_keywords and not any(
                keyword in normalized_subject for keyword in normalized_keywords
            ):
                continue

            invoice_email = self._fetch_message(message)
            if invoice_email and invoice_email.attachments:
                results.append(invoice_email)

        logger.info("Microsoft Graph extracted %d emails with PDF attachments", len(results))
        return results

    def mark_as_read(self, uid: str) -> bool:
        if self._http is None:
            raise RuntimeError("Not connected - call connect() first")
        try:
            self._api_patch(f"{GRAPH_API_BASE}/me/messages/{uid}", json={"isRead": True})
            logger.info("Marked message %s as read", uid)
            return True
        except Exception as exc:
            logger.error("Error marking Microsoft message %s as read: %s", uid, exc)
            return False

    def send_reply(self, to: str, subject: str, body: str) -> None:
        raise NotImplementedError(
            "send_reply is not supported for Microsoft Graph email client"
        )

    def disconnect(self) -> None:
        if self._http is not None:
            self._http.close()
            self._http = None
            logger.info("Microsoft Graph client disconnected")

    def _is_token_expired(self) -> bool:
        if self._token_expires_at is None:
            return True
        buffer = timedelta(seconds=TOKEN_EXPIRY_BUFFER_SECS)
        return datetime.now(UTC) >= (self._token_expires_at - buffer)

    def _refresh_access_token(self) -> None:
        token_url = (
            f"https://login.microsoftonline.com/{self._tenant_id}/oauth2/v2.0/token"
        )
        response = httpx.post(
            token_url,
            data={
                "grant_type": "refresh_token",
                "refresh_token": self._refresh_token,
                "client_id": self._client_id,
                "client_secret": self._client_secret,
            },
            timeout=15.0,
        )
        response.raise_for_status()
        token_data: dict[str, Any] = response.json()

        self._access_token = token_data["access_token"]
        expires_in = int(token_data.get("expires_in", 3600))
        self._token_expires_at = datetime.now(UTC) + timedelta(seconds=expires_in)

        new_refresh_token = token_data.get("refresh_token")
        if isinstance(new_refresh_token, str) and new_refresh_token:
            self._refresh_token = new_refresh_token

        if self._on_token_refresh:
            self._on_token_refresh(
                self._access_token,
                self._refresh_token,
                self._token_expires_at,
            )

    def _auth_headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._access_token}"}

    def _api_get(
        self, url: str, params: dict[str, str] | None = None
    ) -> dict[str, Any]:
        assert self._http is not None
        if self._is_token_expired():
            self._refresh_access_token()

        response = self._http.get(url, headers=self._auth_headers(), params=params)
        if response.status_code == 401:
            self._refresh_access_token()
            response = self._http.get(url, headers=self._auth_headers(), params=params)

        response.raise_for_status()
        result: dict[str, Any] = response.json()
        return result

    def _api_patch(
        self, url: str, json: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        assert self._http is not None
        if self._is_token_expired():
            self._refresh_access_token()

        response = self._http.patch(url, headers=self._auth_headers(), json=json)
        if response.status_code == 401:
            self._refresh_access_token()
            response = self._http.patch(url, headers=self._auth_headers(), json=json)

        response.raise_for_status()
        result: dict[str, Any] = response.json() if response.content else {}
        return result

    def _fetch_message(self, message: dict[str, Any]) -> InvoiceEmail | None:
        message_id = str(message.get("id", ""))
        if not message_id:
            return None

        attachments_response = self._api_get(
            f"{GRAPH_API_BASE}/me/messages/{message_id}/attachments",
            params={"$select": "id,name,contentType,contentBytes"},
        )
        attachments = self._extract_pdf_attachments(
            attachments_response.get("value", [])
        )
        if not attachments:
            return None

        from_email = (
            message.get("from", {})
            .get("emailAddress", {})
            .get("address", "")
        )

        return InvoiceEmail(
            message_id=str(message.get("internetMessageId") or message_id),
            from_email=str(from_email),
            subject=str(message.get("subject", "")),
            uid=message_id,
            attachments=attachments,
        )

    def _extract_pdf_attachments(
        self, attachments: list[dict[str, Any]]
    ) -> list[EmailAttachment]:
        results: list[EmailAttachment] = []
        for attachment in attachments:
            filename = str(attachment.get("name", ""))
            content_type = str(attachment.get("contentType", ""))
            content_bytes = attachment.get("contentBytes")

            if not filename.lower().endswith(".pdf"):
                continue
            if content_type and content_type != "application/pdf":
                continue
            if not isinstance(content_bytes, str):
                continue

            content = base64.b64decode(content_bytes)
            results.append(EmailAttachment(filename=filename, content=content))

        return results
