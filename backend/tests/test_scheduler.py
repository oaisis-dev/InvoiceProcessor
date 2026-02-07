import unittest
from unittest.mock import patch

import scheduler.jobs as jobs


class TestScheduler(unittest.TestCase):
    # Test pipeline success scenario with multiple attachments
    @patch("scheduler.jobs.mail")
    @patch("scheduler.jobs.process_invoice_file")
    def test_pipeline_success(self, mock_process_invoice_file, mock_mail):
        mock_mail.connect_to_mailbox.return_value = "mailbox"
        mock_mail.extract_attachments.return_value = [
            {"filenames": ["file1.pdf", "file2.pdf"], "from_email": "test@example.com"}
        ]

        # Run pipeline
        jobs.pipeline()

        # Assertions
        mock_mail.connect_to_mailbox.assert_called_once()
        mock_mail.extract_attachments.assert_called_once_with("mailbox")
        self.assertEqual(mock_process_invoice_file.call_count, 2)
        mock_mail.send_reply.assert_called_once_with(
            "test@example.com", "Invoice Received", "Your invoice(s) has been sent for processing."
        )

    # Test pipeline failure scenario where processing an attachment raises an exception
    @patch("scheduler.jobs.mail")
    @patch("scheduler.jobs.process_invoice_file")
    def test_pipeline_failure(self, mock_process_invoice_file, mock_mail):
        # Setup mocks
        mock_mail.connect_to_mailbox.return_value = "mailbox"
        mock_mail.extract_attachments.return_value = [
            {"filenames": ["file1.pdf", "file2.pdf"], "from_email": "test@example.com"}
        ]
        # Simulate exception on first file
        def side_effect(filename):
            if filename == "file1.pdf":
                raise Exception("Processing failed")
        mock_process_invoice_file.side_effect = side_effect

        # Run pipeline
        jobs.pipeline()

        # Failure path sends a reply with failed attachments
        mock_mail.send_reply.assert_called_once_with(
            to_email="test@example.com",
            subject="Invoice Failed",
            body="Some invoice(s) could not be processed. See attached files for review.",
            attachments=["invoices/tmp/file1.pdf"],
        )

    # Test pipeline with multiple emails, each with their own attachments
    @patch("scheduler.jobs.mail")
    @patch("scheduler.jobs.process_invoice_file")
    def test_pipeline_multiple_emails(self, mock_process_invoice_file, mock_mail):
        mock_mail.connect_to_mailbox.return_value = "mailbox"
        mock_mail.extract_attachments.return_value = [
            {"filenames": ["file1.pdf"], "from_email": "a@example.com"},
            {"filenames": ["file2.pdf"], "from_email": "b@example.com"},
        ]

        jobs.pipeline()

        self.assertEqual(mock_process_invoice_file.call_count, 2)
        calls = [
            unittest.mock.call("a@example.com", "Invoice Received", "Your invoice(s) has been sent for processing."),
            unittest.mock.call("b@example.com", "Invoice Received", "Your invoice(s) has been sent for processing."),
        ]
        mock_mail.send_reply.assert_has_calls(calls, any_order=True)

if __name__ == "__main__":
    unittest.main()
