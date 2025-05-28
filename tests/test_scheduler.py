import unittest
from unittest.mock import patch, MagicMock
import logging
import os
import scheduler.jobs as jobs

log_dir = ".logs"
os.makedirs(log_dir, exist_ok=True)
log_path = os.path.join(log_dir, "test.log")
logging.basicConfig(
    filename=log_path,
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)

class TestScheduler(unittest.TestCase):
    # Test pipeline success scenario with multiple attachments
    @patch("scheduler.jobs.mail")
    @patch("scheduler.jobs.process_invoice_file")
    def test_pipeline_success(self, mock_process_invoice_file, mock_mail):
        logging.info("Testing pipeline success scenario with multiple attachments...")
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
        logging.info("Pipeline success scenario test passed.")

    # Test pipeline failure scenario where processing an attachment raises an exception
    @patch("scheduler.jobs.mail")
    @patch("scheduler.jobs.process_invoice_file")
    def test_pipeline_failure(self, mock_process_invoice_file, mock_mail):
        # Setup mocks
        logging.info("Testing pipeline failure scenario where processing an attachment raises an exception...")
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

        # send_reply should not be called for failure (commented out in code)
        mock_mail.send_reply.assert_not_called()
        logging.info("Pipeline failure scenario test passed.")

    # Test pipeline with multiple emails, each with their own attachments
    @patch("scheduler.jobs.mail")
    @patch("scheduler.jobs.process_invoice_file")
    def test_pipeline_multiple_emails(self, mock_process_invoice_file, mock_mail):
        logging.info("Testing pipeline with multiple emails, each with their own attachments...")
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
        logging.info("Pipeline multiple emails scenario test passed.")

if __name__ == "__main__":
    unittest.main()