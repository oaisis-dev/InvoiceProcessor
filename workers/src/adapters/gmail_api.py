"""Gmail API email client using OAuth 2.0 tokens.

Implements the EmailClient protocol using the Gmail REST API.
Replaces IMAP basic auth with OAuth 2.0 access tokens.

Token refresh is handled transparently — if the access token is expired,
it's refreshed using the refresh token before making API calls.
"""

from __future__ import annotations

import base64
import email.utils
from collections.abc import Callable, Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx

from src.ports.email_client import EmailAttachment, InvoiceEmail
from src.utils.logging import get_logger

logger = get_logger(__name__)

GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me"
TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token"

# Refresh 5 minutes before actual expiry to avoid mid-request failures.
TOKEN_EXPIRY_BUFFER_SECS = 300


class GmailApiEmailClient:
    """Gmail API email client using OAuth 2.0 tokens.

    Conforms to the ``EmailClient`` protocol defined in
    ``src.ports.email_client``.  All methods are synchronous because
    email polling runs in a blocking worker loop.
    """

    def __init__(
        self,
        access_token: str,
        refresh_token: str,
        client_id: str,
        client_secret: str,
        token_expires_at: datetime | None = None,
        on_token_refresh: Callable[[str, str, datetime], None] | None = None,
    ) -> None:
        self._access_token = access_token
        self._refresh_token = refresh_token
        self._client_id = client_id
        self._client_secret = client_secret
        self._token_expires_at = token_expires_at
        self._on_token_refresh = on_token_refresh
        self._http: httpx.Client | None = None

    # -- EmailClient protocol --------------------------------------------------

    def connect(self) -> None:
        """Initialize HTTP client and refresh token if needed."""
        self._http = httpx.Client(timeout=30.0)
        if self._is_token_expired():
            self._refresh_access_token()

    def fetch_invoice_emails(
        self, subject_keywords: Sequence[str], since_days: int
    ) -> list[InvoiceEmail]:
        """Fetch emails matching discovery keywords within a rolling date window."""
        if self._http is None:
            raise RuntimeError("Not connected — call connect() first")

        since_ts = int((datetime.now(UTC) - timedelta(days=since_days)).timestamp())
        normalized_keywords = [keyword.strip() for keyword in subject_keywords if keyword.strip()]
        if normalized_keywords:
            keyword_query = " OR ".join(
                f'subject:"{keyword}"' for keyword in normalized_keywords
            )
            query = f"({keyword_query}) after:{since_ts}"
        else:
            query = f"after:{since_ts}"
        logger.info("Gmail API search: %s", query)

        # Paginate through all matching messages
        message_ids: list[str] = []
        page_token: str | None = None
        while True:
            params: dict[str, str] = {"q": query, "maxResults": "100"}
            if page_token:
                params["pageToken"] = page_token

            resp = self._api_get("/messages", params=params)
            messages: list[dict[str, str]] = resp.get("messages", [])
            message_ids.extend(m["id"] for m in messages)

            page_token = resp.get("nextPageToken")
            if not page_token:
                break

        logger.info("Found %d messages matching criteria", len(message_ids))

        results: list[InvoiceEmail] = []
        for msg_id in message_ids:
            invoice_email = self._fetch_message(msg_id)
            if invoice_email and invoice_email.attachments:
                results.append(invoice_email)

        logger.info("Extracted %d emails with PDF attachments", len(results))
        return results

    def mark_as_read(self, uid: str) -> bool:
        """Mark a message as read by removing the UNREAD label."""
        if self._http is None:
            raise RuntimeError("Not connected — call connect() first")
        try:
            self._api_post(
                f"/messages/{uid}/modify",
                json={"removeLabelIds": ["UNREAD"]},
            )
            logger.info("Marked message %s as read", uid)
            return True
        except Exception as exc:
            logger.error("Error marking message %s as read: %s", uid, exc)
            return False

    def send_reply(self, to: str, subject: str, body: str) -> None:
        """Not implemented — Gmail send requires the ``gmail.send`` scope."""
        raise NotImplementedError(
            "send_reply is not supported for Gmail API client "
            "(requires gmail.send scope)"
        )

    def disconnect(self) -> None:
        """Close the HTTP client."""
        if self._http is not None:
            self._http.close()
            self._http = None
            logger.info("Gmail API client disconnected")

    # -- Token management ------------------------------------------------------

    def _is_token_expired(self) -> bool:
        if self._token_expires_at is None:
            return True
        buffer = timedelta(seconds=TOKEN_EXPIRY_BUFFER_SECS)
        return datetime.now(UTC) >= (self._token_expires_at - buffer)

    def _refresh_access_token(self) -> None:
        """Refresh the OAuth access token using the refresh token."""
        logger.info("Refreshing Gmail OAuth access token")
        resp = httpx.post(
            TOKEN_ENDPOINT,
            data={
                "grant_type": "refresh_token",
                "refresh_token": self._refresh_token,
                "client_id": self._client_id,
                "client_secret": self._client_secret,
            },
            timeout=15.0,
        )
        resp.raise_for_status()
        token_data: dict[str, Any] = resp.json()

        self._access_token = token_data["access_token"]
        expires_in: int = token_data.get("expires_in", 3600)
        self._token_expires_at = datetime.now(UTC) + timedelta(seconds=expires_in)

        # Google may issue a new refresh token (rare but possible).
        new_refresh = token_data.get("refresh_token")
        if new_refresh:
            self._refresh_token = new_refresh

        logger.info(
            "Token refreshed, expires at %s", self._token_expires_at.isoformat()
        )

        if self._on_token_refresh:
            self._on_token_refresh(
                self._access_token,
                self._refresh_token,
                self._token_expires_at,
            )

    # -- HTTP helpers ----------------------------------------------------------

    def _auth_headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._access_token}"}

    def _api_get(
        self, path: str, params: dict[str, str] | None = None
    ) -> dict[str, Any]:
        """Authenticated GET against the Gmail API with automatic 401 retry."""
        assert self._http is not None
        if self._is_token_expired():
            self._refresh_access_token()

        url = f"{GMAIL_API_BASE}{path}"
        resp = self._http.get(url, headers=self._auth_headers(), params=params)

        if resp.status_code == 401:
            self._refresh_access_token()
            resp = self._http.get(url, headers=self._auth_headers(), params=params)

        resp.raise_for_status()
        result: dict[str, Any] = resp.json()
        return result

    def _api_post(
        self, path: str, json: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        """Authenticated POST against the Gmail API with automatic 401 retry."""
        assert self._http is not None
        if self._is_token_expired():
            self._refresh_access_token()

        url = f"{GMAIL_API_BASE}{path}"
        resp = self._http.post(url, headers=self._auth_headers(), json=json)

        if resp.status_code == 401:
            self._refresh_access_token()
            resp = self._http.post(url, headers=self._auth_headers(), json=json)

        resp.raise_for_status()
        result: dict[str, Any] = resp.json()
        return result

    # -- Message parsing -------------------------------------------------------

    def _fetch_message(self, message_id: str) -> InvoiceEmail | None:
        """Fetch a single message and extract PDF attachments."""
        msg_data = self._api_get(
            f"/messages/{message_id}", params={"format": "full"}
        )

        headers = {
            h["name"].lower(): h["value"]
            for h in msg_data.get("payload", {}).get("headers", [])
        }

        rfc_message_id = headers.get("message-id", "")
        from_email = email.utils.parseaddr(headers.get("from", ""))[1]
        subject = headers.get("subject", "")

        attachments = self._extract_pdf_attachments(
            message_id, msg_data.get("payload", {})
        )

        if not attachments:
            return None

        return InvoiceEmail(
            message_id=rfc_message_id,
            from_email=from_email,
            subject=subject,
            uid=message_id,  # Gmail message ID — used by mark_as_read
            attachments=attachments,
        )

    def _extract_pdf_attachments(
        self, message_id: str, payload: dict[str, Any]
    ) -> list[EmailAttachment]:
        """Recursively extract PDF attachments from a message payload."""
        attachments: list[EmailAttachment] = []
        self._walk_parts(message_id, payload, attachments)
        return attachments

    def _walk_parts(
        self,
        message_id: str,
        part: dict[str, Any],
        attachments: list[EmailAttachment],
    ) -> None:
        """Walk the MIME tree, collecting PDF attachments."""
        filename = part.get("filename", "")

        if filename and filename.lower().endswith(".pdf"):
            body = part.get("body", {})
            attachment_id: str | None = body.get("attachmentId")

            if attachment_id:
                # Large attachment stored separately — fetch by ID.
                att_data = self._api_get(
                    f"/messages/{message_id}/attachments/{attachment_id}"
                )
                data_b64: str = att_data.get("data", "")
            else:
                # Small attachment inlined in body.data.
                data_b64 = body.get("data", "")

            if data_b64:
                content = base64.urlsafe_b64decode(data_b64)
                attachments.append(
                    EmailAttachment(filename=filename, content=content)
                )
                logger.info(
                    "Extracted PDF attachment: %s (%d bytes)",
                    filename,
                    len(content),
                )

        # Recurse into sub-parts (multipart messages).
        for sub_part in part.get("parts", []):
            self._walk_parts(message_id, sub_part, attachments)
