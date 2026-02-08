from __future__ import annotations

import email as email_lib
from email.message import EmailMessage
from email.mime.application import MIMEApplication
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

from src.adapters.imap_email import ImapEmailClient
from src.ports.email_client import EmailAttachment


class TestExtractPdfAttachments:
    """Tests for the _extract_pdf_attachments static method."""

    def _make_email_with_pdf(self, filename: str = "invoice.pdf") -> MIMEMultipart:
        msg = MIMEMultipart()
        msg["From"] = "sender@example.com"
        msg["To"] = "receiver@example.com"
        msg["Subject"] = "Invoice Upload"
        msg["Message-ID"] = "<test-msg-id@example.com>"

        text_part = MIMEText("Please see attached invoice.")
        msg.attach(text_part)

        pdf_part = MIMEApplication(b"%PDF-1.4 test content", _subtype="pdf")
        pdf_part.add_header("Content-Disposition", "attachment", filename=filename)
        msg.attach(pdf_part)

        return msg

    def test_extracts_pdf_attachment(self) -> None:
        msg = self._make_email_with_pdf()
        attachments = ImapEmailClient._extract_pdf_attachments(msg)

        assert len(attachments) == 1
        assert attachments[0].filename == "invoice.pdf"
        assert b"%PDF-1.4" in attachments[0].content

    def test_skips_non_pdf_attachments(self) -> None:
        msg = MIMEMultipart()
        msg["From"] = "sender@example.com"
        msg["Message-ID"] = "<test@example.com>"

        csv_part = MIMEApplication(b"a,b,c", _subtype="csv")
        csv_part.add_header("Content-Disposition", "attachment", filename="data.csv")
        msg.attach(csv_part)

        attachments = ImapEmailClient._extract_pdf_attachments(msg)
        assert len(attachments) == 0

    def test_extracts_multiple_pdfs(self) -> None:
        msg = MIMEMultipart()
        msg["From"] = "sender@example.com"
        msg["Message-ID"] = "<test@example.com>"

        for name in ["invoice1.pdf", "invoice2.pdf"]:
            pdf_part = MIMEApplication(b"%PDF-1.4 data", _subtype="pdf")
            pdf_part.add_header("Content-Disposition", "attachment", filename=name)
            msg.attach(pdf_part)

        attachments = ImapEmailClient._extract_pdf_attachments(msg)
        assert len(attachments) == 2
        assert attachments[0].filename == "invoice1.pdf"
        assert attachments[1].filename == "invoice2.pdf"

    def test_skips_parts_without_disposition(self) -> None:
        msg = MIMEMultipart()
        msg["From"] = "sender@example.com"
        msg["Message-ID"] = "<test@example.com>"

        text_part = MIMEText("Just text, no attachment")
        msg.attach(text_part)

        attachments = ImapEmailClient._extract_pdf_attachments(msg)
        assert len(attachments) == 0

    def test_mixed_pdf_and_non_pdf(self) -> None:
        msg = MIMEMultipart()
        msg["From"] = "sender@example.com"
        msg["Message-ID"] = "<test@example.com>"

        pdf_part = MIMEApplication(b"%PDF-1.4 data", _subtype="pdf")
        pdf_part.add_header("Content-Disposition", "attachment", filename="invoice.pdf")
        msg.attach(pdf_part)

        xlsx_part = MIMEApplication(b"xlsx data", _subtype="xlsx")
        xlsx_part.add_header("Content-Disposition", "attachment", filename="report.xlsx")
        msg.attach(xlsx_part)

        attachments = ImapEmailClient._extract_pdf_attachments(msg)
        assert len(attachments) == 1
        assert attachments[0].filename == "invoice.pdf"
