import unittest
from unittest.mock import MagicMock, patch

import Mail_Processing.mail as mail_module


class TestMailProcessing(unittest.TestCase):
    # Test successful mailbox connection using mocks.
    @patch("Mail_Processing.mail.imaplib.IMAP4_SSL")
    @patch("Mail_Processing.mail.EMAIL_ACCOUNT", "test@example.com")
    @patch("Mail_Processing.mail.EMAIL_PASSWORD", "password")
    @patch("Mail_Processing.mail.IMAP_SERVER", "imap.example.com")
    def test_connect_to_mailbox_success(self, mock_imap):
        # Setup mock
        mock_mail = MagicMock()
        mock_imap.return_value = mock_mail

        result = mail_module.connect_to_mailbox()

        mock_imap.assert_called_once_with("imap.example.com")
        mock_mail.login.assert_called_once_with("test@example.com", "password")
        mock_mail.select.assert_called_once_with("inbox")
        self.assertEqual(result, mock_mail)

    # Test that connect_to_mailbox raises Exception on IMAP4_SSL failure.
    @patch("Mail_Processing.mail.imaplib.IMAP4_SSL", side_effect=Exception("Connection failed"))
    @patch("Mail_Processing.mail.EMAIL_ACCOUNT", "test@example.com")
    @patch("Mail_Processing.mail.EMAIL_PASSWORD", "password")
    @patch("Mail_Processing.mail.IMAP_SERVER", "imap.example.com")
    def test_connect_to_mailbox_failure(self, mock_imap):
        with self.assertRaises(Exception) as context:
            mail_module.connect_to_mailbox()
        self.assertIn("Connection failed", str(context.exception))

    # Test extracting attachments when an attachment is present.
    @patch("Mail_Processing.mail.decode_header")
    @patch("Mail_Processing.mail.os.path.exists", return_value=True)
    @patch("Mail_Processing.mail.os.makedirs")
    @patch("Mail_Processing.mail.os.path.join", side_effect=lambda a, b: f"{a}/{b}")
    @patch("Mail_Processing.mail.open", create=True)
    def test_extract_attachments_with_attachment(
        self, mock_open, mock_join, mock_makedirs, mock_exists, mock_decode_header
    ):
        # Prepare mocks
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
            mock_open.assert_called()  # File should be opened for writing

    # Test extracting attachments when there are no attachments.
    @patch("Mail_Processing.mail.decode_header")
    @patch("Mail_Processing.mail.os.path.exists", return_value=True)
    @patch("Mail_Processing.mail.os.makedirs")
    @patch("Mail_Processing.mail.os.path.join", side_effect=lambda a, b: f"{a}/{b}")
    @patch("Mail_Processing.mail.open", create=True)
    def test_extract_attachments_no_attachments(
        self, mock_open, mock_join, mock_makedirs, mock_exists, mock_decode_header
    ):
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

    # Test extracting attachments from multiple emails (one with, one without attachment).
    @patch("Mail_Processing.mail.decode_header")
    @patch("Mail_Processing.mail.os.path.exists", return_value=True)
    @patch("Mail_Processing.mail.os.makedirs")
    @patch("Mail_Processing.mail.os.path.join", side_effect=lambda a, b: f"{a}/{b}")
    @patch("Mail_Processing.mail.open", create=True)
    def test_extract_attachments_multiple_emails(
        self, mock_open, mock_join, mock_makedirs, mock_exists, mock_decode_header
    ):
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

    # Test sending a reply without attachments.
    @patch("Mail_Processing.mail.smtplib.SMTP")
    @patch("Mail_Processing.mail.EMAIL_ACCOUNT", "test@example.com")
    @patch("Mail_Processing.mail.EMAIL_PASSWORD", "password")
    @patch("Mail_Processing.mail.SMTP_SERVER", "smtp.example.com")
    @patch("Mail_Processing.mail.SMTP_PORT", 587)
    def test_send_reply_without_attachments(self, mock_smtp):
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

    # Test sending a reply with attachments.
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
        mock_file = MagicMock()
        mock_file.read.return_value = b"filedata"
        mock_open.return_value.__enter__.return_value = mock_file
        mock_server = MagicMock()
        mock_smtp.return_value.__enter__.return_value = mock_server

        mail_module.send_reply("to@example.com", "Test Subject", "Test Body", attachments=["/tmp/test.pdf"])

        mock_open.assert_called_once_with("/tmp/test.pdf", "rb")
        mock_guess_type.assert_called_once_with("/tmp/test.pdf")
        mock_basename.assert_called_once_with("/tmp/test.pdf")
        mock_server.send_message.assert_called_once()
        sent_msg = mock_server.send_message.call_args[0][0]
        self.assertEqual(sent_msg["To"], "to@example.com")
        self.assertEqual(sent_msg["Subject"], "Test Subject")
        # Check that an attachment was added
        self.assertTrue(any(part.get_filename() == "test.pdf" for part in sent_msg.iter_attachments()))

    # Test sending a reply when opening an attachment fails.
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
        mock_server = MagicMock()
        mock_smtp.return_value.__enter__.return_value = mock_server

        # Should not raise, just print error
        mail_module.send_reply("to@example.com", "Test Subject", "Test Body", attachments=["/tmp/fail.pdf"])

        mock_open.assert_called_once_with("/tmp/fail.pdf", "rb")
        mock_server.send_message.assert_called_once()
        sent_msg = mock_server.send_message.call_args[0][0]
        self.assertEqual(sent_msg["To"], "to@example.com")
        self.assertEqual(sent_msg["Subject"], "Test Subject")

    # Test marking an email as read successfully.
    @patch("Mail_Processing.mail.imaplib.IMAP4_SSL")
    @patch("Mail_Processing.mail.EMAIL_ACCOUNT", "test@example.com")
    @patch("Mail_Processing.mail.EMAIL_PASSWORD", "password")
    @patch("Mail_Processing.mail.IMAP_SERVER", "imap.example.com")
    def test_mark_email_as_read_success(self, mock_imap):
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

    # Test marking an email as read when the result is not OK.
    @patch("Mail_Processing.mail.imaplib.IMAP4_SSL")
    @patch("Mail_Processing.mail.EMAIL_ACCOUNT", "test@example.com")
    @patch("Mail_Processing.mail.EMAIL_PASSWORD", "password")
    @patch("Mail_Processing.mail.IMAP_SERVER", "imap.example.com")
    def test_mark_email_as_read_failure_result_not_ok(self, mock_imap):
        mock_mail = MagicMock()
        mock_imap.return_value = mock_mail
        mock_mail.uid.return_value = ('NO', [b'1'])
        result = mail_module.mark_email_as_read("456")
        self.assertFalse(result)
        mock_mail.logout.assert_called_once()

    # Test marking an email as read when an exception is raised.
    @patch("Mail_Processing.mail.imaplib.IMAP4_SSL", side_effect=Exception("IMAP error"))
    @patch("Mail_Processing.mail.EMAIL_ACCOUNT", "test@example.com")
    @patch("Mail_Processing.mail.EMAIL_PASSWORD", "password")
    @patch("Mail_Processing.mail.IMAP_SERVER", "imap.example.com")
    def test_mark_email_as_read_exception(self, mock_imap):
        result = mail_module.mark_email_as_read("789")
        self.assertFalse(result)

if __name__ == "__main__":
    unittest.main()
