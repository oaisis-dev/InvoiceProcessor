# scheduler/jobs.py
from services.processor import process_invoice_file
import Mail_Processing.mail as mail

def pipeline():
    """
    Master integration pipeline:
    - Fetch emails with valid attachments
    - Extract raw text from PDF
    - Send to LLM for metadata
    - Use vendor-specific regex for item extraction
    """
    mailbox = mail.connect_to_mailbox()
    emails = mail.extract_attachments(mailbox)

    for email in emails:
        success = True
        for filename in email["filenames"]:
            try:
                process_invoice_file(filename)
            except Exception as e:
                print(f"❌ Error: {e}")
                success = False
        if success:
            mail.send_reply(email["from_email"], "Invoice Received", "Your invoice(s) has been sent for processing.")
        else:
            #mail.send_reply(email["from_email"], "Invoice Failed", "We were unable to process your invoice(s). Please try again.")
            pass  
