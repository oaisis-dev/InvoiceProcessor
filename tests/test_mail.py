import unittest
from unittest.mock import patch, MagicMock
import logging
import Mail_Processing.mail as mail_module
import os

log_dir = ".logs"
os.makedirs(log_dir, exist_ok=True)
log_path = os.path.join(log_dir, "test.log")
logging.basicConfig(
    filename=log_path,
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)

class TestMailProcessing(unittest.TestCase):
    # Setup logging before each test
    def setUp(self):
        logging.info("----- Starting test: %s -----", self._testMethodName)

    # Log after each test
    def tearDown(self):
        logging.info("----- Finished test: %s -----", self._testMethodName)

    # Test successful mailbox connection
    @patch("Mail_Processing.mail.imaplib.IMAP4_SSL")
    @patch("Mail_Processing.mail.EMAIL_ACCOUNT", "test@example.com")
    @patch("Mail_Processing.mail.EMAIL_PASSWORD", "password")
    @patch("Mail_Processing.mail.IMAP_SERVER", "imap.example.com")
    def test_connect_to_mailbox_success(self, mock_imap):
        logging.info("Testing successful mailbox connection...")
        mock_mail = MagicMock()
        mock_imap.return_value = mock_mail

        result = mail_module.connect_to_mailbox()

        mock_imap.assert_called_once_with("imap.example.com")
        mock_mail.login.assert_called_once_with("test@example.com", "password")
        mock_mail.select.assert_called_once_with("inbox")
        self.assertEqual(result, mock_mail)
        logging.info("Mailbox connection test passed.")

    # Test mailbox connection failure
    @patch("Mail_Processing.mail.imaplib.IMAP4_SSL", side_effect=Exception("Connection failed"))
    @patch("Mail_Processing.mail.EMAIL_ACCOUNT", "test@example.com")
    @patch("Mail_Processing.mail.EMAIL_PASSWORD", "password")
    @patch("Mail_Processing.mail.IMAP_SERVER", "imap.example.com")
    def test_connect_to_mailbox_failure(self, mock_imap):
        logging.info("Testing mailbox connection failure...")
        with self.assertRaises(Exception) as context:
            mail_module.connect_to_mailbox()
        self.assertIn("Connection failed", str(context.exception))
        logging.info("Mailbox connection failure test passed.")

    # Test extraction of attachments when an attachment is present
    @patch("Mail_Processing.mail.decode_header")
    @patch("Mail_Processing.mail.os.path.exists", return_value=True)
    @patch("Mail_Processing.mail.os.makedirs")
    @patch("Mail_Processing.mail.os.path.join", side_effect=lambda a, b: f"{a}/{b}")
    @patch("Mail_Processing.mail.open", create=True)
    def test_extract_attachments_with_attachment(
        self, mock_open, mock_join, mock_makedirs, mock_exists, mock_decode_header
    ):
        logging.info("Testing extraction of attachments with an attachment present...")
        mock_mail_obj = MagicMock()
        mock_mail_obj.search.return_value = (None, [b'1'])
        mock_mail_obj.fetch.return_value = (None, [(None, b"raw_email_bytes")])
        # Mock email.message_from_bytes and its return value
        mock_msg = MagicMock()
        mock_msg.get.side_effect = lambda k: {"Message-ID": "msgid", "From": "Test <sender@example.com>"}.get(k)
        mock_msg.walk.return_value = [
            MagicMock(
                get_content_maintype=MagicMock(return_value="application"),
                get=MagicMock(side_effect=lambda k: "attachment" if k == "Content-Disposition" else None),
                get_filename=MagicMock(return_value="test.pdf"),
                get_payload=MagicMock(return_value=b"filecontent", decode=True)
            )
        ]
        with patch("Mail_Processing.mail.email.message_from_bytes", return_value=mock_msg):
            mock_decode_header.return_value = [("test.pdf", None)]
            result = mail_module.extract_attachments(mock_mail_obj)
            self.assertEqual(len(result), 1)
            self.assertEqual(result[0]["message_id"], "msgid")
            self.assertEqual(result[0]["from_email"], "sender@example.com")
            self.assertEqual(result[0]["filenames"], ["test.pdf"])
            self.assertTrue(result[0]["file_paths"][0].endswith("test.pdf"))
            mock_open.assert_called()
        logging.info("Attachment extraction with attachment test passed.")

    # Test extraction of attachments when no attachments are present
    @patch("Mail_Processing.mail.decode_header")
    @patch("Mail_Processing.mail.os.path.exists", return_value=True)
    @patch("Mail_Processing.mail.os.makedirs")
    @patch("Mail_Processing.mail.os.path.join", side_effect=lambda a, b: f"{a}/{b}")
    @patch("Mail_Processing.mail.open", create=True)
    def test_extract_attachments_no_attachments(
        self, mock_open, mock_join, mock_makedirs, mock_exists, mock_decode_header
    ):
        logging.info("Testing extraction of attachments with no attachments present...")
        mock_mail_obj = MagicMock()
        mock_mail_obj.search.return_value = (None, [b'1'])
        mock_mail_obj.fetch.return_value = (None, [(None, b"raw_email_bytes")])
        
        # Email with no attachments
        mock_msg = MagicMock()
        mock_msg.get.side_effect = lambda k: {"Message-ID": "msgid", "From": "Test <sender@example.com>"}.get(k)
               
        # Only one part, but no filename
        part = MagicMock(
            get_content_maintype=MagicMock(return_value="application"),
            get=MagicMock(side_effect=lambda k: "attachment" if k == "Content-Disposition" else None),
            get_filename=MagicMock(return_value=None),
            get_payload=MagicMock(return_value=b"", decode=True)
        )
        mock_msg.walk.return_value = [part]
        with patch("Mail_Processing.mail.email.message_from_bytes", return_value=mock_msg):
            result = mail_module.extract_attachments(mock_mail_obj)
            self.assertEqual(len(result), 1)
            self.assertEqual(result[0]["file_paths"], [])
            self.assertEqual(result[0]["filenames"], [])
            mock_open.assert_not_called()
        logging.info("Attachment extraction with no attachments test passed.")
       
    # Test extraction of attachments from multiple emails
    @patch("Mail_Processing.mail.decode_header")
    @patch("Mail_Processing.mail.os.path.exists", return_value=True)
    @patch("Mail_Processing.mail.os.makedirs")
    @patch("Mail_Processing.mail.os.path.join", side_effect=lambda a, b: f"{a}/{b}")
    @patch("Mail_Processing.mail.open", create=True)
    def test_extract_attachments_multiple_emails(
        self, mock_open, mock_join, mock_makedirs, mock_exists, mock_decode_header
    ):
        logging.info("Testing extraction of attachments from multiple emails...")
        mock_mail_obj = MagicMock()
        mock_mail_obj.search.return_value = (None, [b'1 2'])
        # Two emails
        def fetch_side_effect(email_id, _):
            if email_id == b'1':
                return (None, [(None, b"raw_email_bytes1")])
            else:
                return (None, [(None, b"raw_email_bytes2")])
        mock_mail_obj.fetch.side_effect = fetch_side_effect

        # Email 1: with attachment
        mock_msg1 = MagicMock()
        mock_msg1.get.side_effect = lambda k: {"Message-ID": "msgid1", "From": "Test1 <a@b.com>"}.get(k)
        part1 = MagicMock(
            get_content_maintype=MagicMock(return_value="application"),
            get=MagicMock(side_effect=lambda k: "attachment" if k == "Content-Disposition" else None),
            get_filename=MagicMock(return_value="file1.pdf"),
            get_payload=MagicMock(return_value=b"filecontent1", decode=True)
        )
        mock_msg1.walk.return_value = [part1]

        # Email 2: no attachment
        mock_msg2 = MagicMock()
        mock_msg2.get.side_effect = lambda k: {"Message-ID": "msgid2", "From": "Test2 <c@d.com>"}.get(k)
        part2 = MagicMock(
            get_content_maintype=MagicMock(return_value="application"),
            get=MagicMock(side_effect=lambda k: "attachment" if k == "Content-Disposition" else None),
            get_filename=MagicMock(return_value=None),
            get_payload=MagicMock(return_value=b"", decode=True)
        )
        mock_msg2.walk.return_value = [part2]

        def mfb(raw_bytes):
            if raw_bytes == b"raw_email_bytes1":
                return mock_msg1
            else:
                return mock_msg2

        with patch("Mail_Processing.mail.email.message_from_bytes", side_effect=mfb):
            mock_decode_header.return_value = [("file1.pdf", None)]
            result = mail_module.extract_attachments(mock_mail_obj)
            self.assertEqual(len(result), 2)
            self.assertEqual(result[0]["message_id"], "msgid1")
            self.assertEqual(result[0]["filenames"], ["file1.pdf"])
            self.assertEqual(result[1]["message_id"], "msgid2")
            self.assertEqual(result[1]["filenames"], [])
        logging.info("Attachment extraction from multiple emails test passed.")

    # Test sending reply without attachments
    @patch("Mail_Processing.mail.smtplib.SMTP")
    @patch("Mail_Processing.mail.EMAIL_ACCOUNT", "test@example.com")
    @patch("Mail_Processing.mail.EMAIL_PASSWORD", "password")
    @patch("Mail_Processing.mail.SMTP_SERVER", "smtp.example.com")
    @patch("Mail_Processing.mail.SMTP_PORT", 587)
    def test_send_reply_without_attachments(self, mock_smtp):
        logging.info("Testing sending reply without attachments...")
        mock_server = MagicMock()
        mock_smtp.return_value.__enter__.return_value = mock_server

        mail_module.send_reply("to@example.com", "Test Subject", "Test Body")

        mock_smtp.assert_called_once_with("smtp.example.com", 587)
        mock_server.starttls.assert_called_once()
        mock_server.login.assert_called_once_with("test@example.com", "password")
        mock_server.send_message.assert_called_once()
        sent_msg = mock_server.send_message.call_args[0][0]
        self.assertEqual(sent_msg["To"], "to@example.com")
        self.assertEqual(sent_msg["Subject"], "Test Subject")
        self.assertIn("Test Body", sent_msg.get_content())
        logging.info("Send reply without attachments test passed.")
       
    # Test sending reply with attachments
    @patch("Mail_Processing.mail.smtplib.SMTP")
    @patch("Mail_Processing.mail.open", create=True)
    @patch("Mail_Processing.mail.os.path.basename", side_effect=lambda x: x.split("/")[-1])
    @patch("Mail_Processing.mail.mimetypes.guess_type", return_value=("application/pdf", None))
    @patch("Mail_Processing.mail.EMAIL_ACCOUNT", "test@example.com")
    @patch("Mail_Processing.mail.EMAIL_PASSWORD", "password")
    @patch("Mail_Processing.mail.SMTP_SERVER", "smtp.example.com")
    @patch("Mail_Processing.mail.SMTP_PORT", 587)
    def test_send_reply_with_attachments(
        self, mock_guess_type, mock_basename, mock_open, mock_smtp
    ):
        logging.info("Testing sending reply with attachments...")
        mock_file = MagicMock()
        mock_file.read.return_value = b"filedata"
        mock_open.return_value.__enter__.return_value = mock_file
        mock_server = MagicMock()
        mock_smtp.return_value.__enter__.return_value = mock_server

        mail_module.send_reply("to@example.com", "Test Subject", "Test Body", attachments=["/tmp/test.pdf"])

        mock_open.assert_called_once_with("/tmp/test.pdf", "rb")
        mock_guess_type.assert_called_once_with("/tmp/test.pdf")
        mock_basename.assert_any_call("/tmp/test.pdf")
        mock_server.send_message.assert_called_once()
        sent_msg = mock_server.send_message.call_args[0][0]
        self.assertEqual(sent_msg["To"], "to@example.com")
        self.assertEqual(sent_msg["Subject"], "Test Subject")
        self.assertTrue(any(part.get_filename() == "test.pdf" for part in sent_msg.iter_attachments()))
        logging.info("Send reply with attachments test passed.")
       
    # Test sending reply when attachment open fails
    @patch("Mail_Processing.mail.smtplib.SMTP")
    @patch("Mail_Processing.mail.open", create=True, side_effect=Exception("File error"))
    @patch("Mail_Processing.mail.os.path.basename", side_effect=lambda x: x.split("/")[-1])
    @patch("Mail_Processing.mail.mimetypes.guess_type", return_value=("application/pdf", None))
    @patch("Mail_Processing.mail.EMAIL_ACCOUNT", "test@example.com")
    @patch("Mail_Processing.mail.EMAIL_PASSWORD", "password")
    @patch("Mail_Processing.mail.SMTP_SERVER", "smtp.example.com")
    @patch("Mail_Processing.mail.SMTP_PORT", 587)
    def test_send_reply_attachment_open_fails(
        self, mock_guess_type, mock_basename, mock_open, mock_smtp
    ):
        logging.info("Testing sending reply when attachment open fails...")
        mock_server = MagicMock()
        mock_smtp.return_value.__enter__.return_value = mock_server

        # Should not raise, just print error
        mail_module.send_reply("to@example.com", "Test Subject", "Test Body", attachments=["/tmp/fail.pdf"])

        mock_open.assert_called_once_with("/tmp/fail.pdf", "rb")
        mock_server.send_message.assert_called_once()
        sent_msg = mock_server.send_message.call_args[0][0]
        self.assertEqual(sent_msg["To"], "to@example.com")
        self.assertEqual(sent_msg["Subject"], "Test Subject")
        logging.info("Send reply with attachment open failure test passed.")
       
    # Test marking email as read (success)
    @patch("Mail_Processing.mail.imaplib.IMAP4_SSL")
    @patch("Mail_Processing.mail.EMAIL_ACCOUNT", "test@example.com")
    @patch("Mail_Processing.mail.EMAIL_PASSWORD", "password")
    @patch("Mail_Processing.mail.IMAP_SERVER", "imap.example.com")
    def test_mark_email_as_read_success(self, mock_imap):
        logging.info("Testing marking email as read (success)...")
        mock_mail = MagicMock()
        mock_imap.return_value = mock_mail
        mock_mail.uid.return_value = ('OK', [b'1'])
        result = mail_module.mark_email_as_read("123")
        mock_imap.assert_called_once_with("imap.example.com")
        mock_mail.login.assert_called_once_with("test@example.com", "password")
        mock_mail.select.assert_called_once_with("inbox")
        mock_mail.uid.assert_called_once_with('STORE', "123", '+FLAGS', '(\\Seen)')
        mock_mail.logout.assert_called_once()
        self.assertTrue(result)
        logging.info("Mark email as read (success) test passed.")
       
    # Test marking email as read (result not OK)
    @patch("Mail_Processing.mail.imaplib.IMAP4_SSL")
    @patch("Mail_Processing.mail.EMAIL_ACCOUNT", "test@example.com")
    @patch("Mail_Processing.mail.EMAIL_PASSWORD", "password")
    @patch("Mail_Processing.mail.IMAP_SERVER", "imap.example.com")
    def test_mark_email_as_read_failure_result_not_ok(self, mock_imap):
        logging.info("Testing marking email as read (result not OK)...")
        mock_mail = MagicMock()
        mock_imap.return_value = mock_mail
        mock_mail.uid.return_value = ('NO', [b'1'])
        result = mail_module.mark_email_as_read("456")
        self.assertFalse(result)
        mock_mail.logout.assert_called_once()
        logging.info("Mark email as read (result not OK) test passed.")
       
    # Test marking email as read (exception case)
    @patch("Mail_Processing.mail.imaplib.IMAP4_SSL", side_effect=Exception("IMAP error"))
    @patch("Mail_Processing.mail.EMAIL_ACCOUNT", "test@example.com")
    @patch("Mail_Processing.mail.EMAIL_PASSWORD", "password")
    @patch("Mail_Processing.mail.IMAP_SERVER", "imap.example.com")
    def test_mark_email_as_read_exception(self, mock_imap):
        logging.info("Testing marking email as read (exception case)...")
        result = mail_module.mark_email_as_read("789")
        self.assertFalse(result)
        logging.info("Mark email as read (exception case) test passed.")

if __name__ == "__main__":
    unittest.main()