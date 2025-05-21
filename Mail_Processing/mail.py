import imaplib
import email
import os
from email.header import decode_header
from email.message import EmailMessage
import mimetypes
import smtplib
from typing import List, Dict
from dotenv import load_dotenv


# Configuration
load_dotenv()
EMAIL_ACCOUNT = os.getenv("EMAIL_USER")
EMAIL_PASSWORD = os.getenv("EMAIL_PASS")
IMAP_SERVER = os.getenv("IMAP_SERVER")
SMTP_SERVER = os.getenv("SMTP_SERVER")
SMTP_PORT = 587
INVOICE_FOLDER = "invoices/tmp"

if not os.path.exists(INVOICE_FOLDER):
    os.makedirs(INVOICE_FOLDER)

def connect_to_mailbox():
    mail = imaplib.IMAP4_SSL(IMAP_SERVER)
    mail.login(EMAIL_ACCOUNT, EMAIL_PASSWORD)
    mail.select("inbox")
    return mail

def extract_attachments(mail_obj, subject_filter: str = "Invoice Upload") -> List[Dict]:
    _, messages = mail_obj.search(None, f'SUBJECT "{subject_filter}"')
    email_ids = messages[0].split()
    results = []

    for email_id in email_ids:
        _, data = mail_obj.fetch(email_id, "(RFC822)")
        raw_email = data[0][1]
        msg = email.message_from_bytes(raw_email)
        message_id = msg.get("Message-ID")
        from_email = email.utils.parseaddr(msg.get("From"))[1]
        file_paths = []

        for part in msg.walk():
            if part.get_content_maintype() == 'multipart':
                continue
            if part.get("Content-Disposition") is None:
                continue

            filename = part.get_filename()
            if filename:
                decoded_filename = decode_header(filename)[0][0]
                if isinstance(decoded_filename, bytes):
                    decoded_filename = decoded_filename.decode()
                filepath = os.path.join(INVOICE_FOLDER, decoded_filename)
                with open(filepath, "wb") as f:
                    f.write(part.get_payload(decode=True))
                file_paths.append(filepath)

        result = {
            "message_id": message_id,
            "from_email": from_email,
            "file_paths": file_paths,
            "filenames": [os.path.basename(path) for path in file_paths]
        }
        results.append(result)
    return results

def send_reply(to_email: str, subject: str, body: str, attachments: list[str] = None):
    msg = EmailMessage()
    msg["From"] = EMAIL_ACCOUNT
    msg["To"] = to_email
    msg["Subject"] = subject
    msg.set_content(body)

    # Add attachments if provided
    if attachments:
        for file_path in attachments:
            try:
                with open(file_path, "rb") as f:
                    file_data = f.read()
                    file_name = os.path.basename(file_path)
                    mime_type, _ = mimetypes.guess_type(file_path)
                    maintype, subtype = mime_type.split("/") if mime_type else ("application", "octet-stream")
                    msg.add_attachment(file_data, maintype=maintype, subtype=subtype, filename=file_name)
            except Exception as e:
                print(f"❌ Failed to attach {file_path}: {e}")

    with smtplib.SMTP(SMTP_SERVER, SMTP_PORT) as server:
        server.starttls()
        server.login(EMAIL_ACCOUNT, EMAIL_PASSWORD)
        server.send_message(msg)
        print(f"📤 Email sent to {to_email} with {len(attachments or [])} attachment(s)")

def mark_email_as_read(email_uid):
    """
    Marks an email as read using its UID.

    Args:
        email_uid (str): UID of the email to mark as read.

    Returns:
        bool: True if successful, False otherwise.
    """
    try:
        mail = imaplib.IMAP4_SSL(IMAP_SERVER)
        mail.login(EMAIL_ACCOUNT, EMAIL_PASSWORD)
        mail.select("inbox")
        result = mail.uid('STORE', email_uid, '+FLAGS', '(\\Seen)')
        mail.logout()
        if result[0] == 'OK':
            print(f"✅ Email UID {email_uid} marked as read.")
            return True
        else:
            print(f"⚠️ Unable to mark UID {email_uid} as read.")
            return False
    except Exception as e:
        print(f"❌ Error marking email as read (UID {email_uid}): {e}")
        return False


'''
if __name__ == "__main__":
    mailbox = connect_to_mailbox()
    emails = extract_attachments(mailbox)
    for email in emails:
        if email["file_paths"]:
            send_reply(email["from_email"], "Invoice Received", "Your invoice has been successfully processed.")
        else:
            send_reply(email["from_email"], "Invoice Failed", "We were unable to process your invoice. Please try again.")
    print("Done processing emails.")
'''