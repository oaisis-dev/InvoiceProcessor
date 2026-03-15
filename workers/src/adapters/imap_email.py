"""EmailClient implementation using stdlib imaplib/smtplib.

Adapted from backend/Mail_Processing/mail.py — polls IMAP for invoice
emails with subject filter and date window, extracts PDF attachments
as bytes (no disk writes).

Key changes from the original:
- Returns attachment bytes directly instead of writing to disk
- Uses rolling date window (SINCE) instead of fetching all emails
- Only extracts PDF attachments (non-PDFs are skipped)
- Synchronous interface (email polling is inherently blocking I/O)
"""

from __future__ import annotations

import email as email_lib
import email.utils
import imaplib
import smtplib
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from email.header import decode_header
from email.message import EmailMessage

from src.ports.email_client import EmailAttachment, InvoiceEmail
from src.utils.logging import get_logger

logger = get_logger(__name__)


class ImapEmailClient:
    """IMAP/SMTP email client implementing EmailClient protocol."""

    def __init__(
        self,
        imap_server: str,
        smtp_server: str,
        smtp_port: int,
        username: str,
        password: str,
    ) -> None:
        self._imap_server = imap_server
        self._smtp_server = smtp_server
        self._smtp_port = smtp_port
        self._username = username
        self._password = password
        self._mail: imaplib.IMAP4_SSL | None = None

    def connect(self) -> None:
        """Connect to IMAP server and select inbox."""
        logger.info("Connecting to IMAP server %s", self._imap_server)
        self._mail = imaplib.IMAP4_SSL(self._imap_server)
        self._mail.login(self._username, self._password)
        self._mail.select("inbox")
        logger.info("Connected to mailbox")

    def fetch_invoice_emails(
        self, subject_keywords: Sequence[str], since_days: int
    ) -> list[InvoiceEmail]:
        """Fetch emails matching subject discovery keywords within date window.

        Uses IMAP SINCE search (rolling date window) to avoid re-processing
        very old emails while still catching emails the user may have read
        in their mail client.
        """
        if self._mail is None:
            raise RuntimeError("Not connected — call connect() first")

        since_date = datetime.now(UTC) - timedelta(days=since_days)
        date_str = since_date.strftime("%d-%b-%Y")

        search_criteria = f"(SINCE {date_str})"
        logger.info("Searching emails: %s", search_criteria)

        _, messages = self._mail.search(None, search_criteria)
        email_ids = messages[0].split() if messages[0] else []
        logger.info("Found %d emails matching criteria", len(email_ids))

        normalized_keywords = [
            keyword.strip().lower() for keyword in subject_keywords if keyword.strip()
        ]

        results: list[InvoiceEmail] = []
        for email_id in email_ids:
            _, data = self._mail.fetch(email_id, "(RFC822)")
            raw_email: bytes = data[0][1]  # type: ignore[assignment,index]
            msg = email_lib.message_from_bytes(raw_email)

            message_id = msg.get("Message-ID", "")
            from_email = email.utils.parseaddr(msg.get("From", ""))[1]
            subject = msg.get("Subject", "")
            normalized_subject = subject.strip().lower()
            if normalized_keywords and not any(
                keyword in normalized_subject for keyword in normalized_keywords
            ):
                continue

            attachments = self._extract_pdf_attachments(msg)

            if attachments:
                results.append(
                    InvoiceEmail(
                        message_id=message_id,
                        from_email=from_email,
                        subject=subject,
                        uid=email_id.decode("utf-8"),
                        attachments=attachments,
                    )
                )

        logger.info("Extracted %d emails with PDF attachments", len(results))
        return results

    def mark_as_read(self, uid: str) -> bool:
        """Mark an email as read using its UID."""
        if self._mail is None:
            raise RuntimeError("Not connected — call connect() first")
        try:
            result = self._mail.store(uid, "+FLAGS", "\\Seen")
            success = result[0] == "OK"
            if success:
                logger.info("Marked email %s as read", uid)
            else:
                logger.warning("Failed to mark email %s as read", uid)
            return success
        except Exception as exc:
            logger.error("Error marking email %s as read: %s", uid, exc)
            return False

    def send_reply(self, to: str, subject: str, body: str) -> None:
        """Send a reply email via SMTP."""
        msg = EmailMessage()
        msg["From"] = self._username
        msg["To"] = to
        msg["Subject"] = subject
        msg.set_content(body)

        with smtplib.SMTP(self._smtp_server, self._smtp_port) as server:
            server.starttls()
            server.login(self._username, self._password)
            server.send_message(msg)
        logger.info("Sent reply to %s: %s", to, subject)

    def disconnect(self) -> None:
        """Close the IMAP connection."""
        if self._mail is not None:
            try:
                self._mail.close()
                self._mail.logout()
            except Exception:
                pass
            self._mail = None
            logger.info("Disconnected from IMAP server")

    @staticmethod
    def _extract_pdf_attachments(msg: email_lib.message.Message) -> list[EmailAttachment]:
        """Extract only PDF attachments from an email, returning bytes directly."""
        attachments: list[EmailAttachment] = []

        for part in msg.walk():
            if part.get_content_maintype() == "multipart":
                continue
            if part.get("Content-Disposition") is None:
                continue

            filename = part.get_filename()
            if not filename:
                continue

            decoded_name = decode_header(filename)[0][0]
            if isinstance(decoded_name, bytes):
                decoded_name = decoded_name.decode("utf-8", errors="replace")

            if not decoded_name.lower().endswith(".pdf"):
                logger.debug("Skipping non-PDF attachment: %s", decoded_name)
                continue

            payload = part.get_payload(decode=True)
            if payload and isinstance(payload, bytes):
                attachments.append(
                    EmailAttachment(filename=decoded_name, content=payload)
                )
                logger.info("Extracted PDF attachment: %s (%d bytes)", decoded_name, len(payload))

        return attachments
