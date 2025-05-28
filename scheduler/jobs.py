# scheduler/jobs.py
from services.processor import process_invoice_file
from  File_Handling.autorotate import pdf_needs_rotation, auto_rotate
import Mail_Processing.mail as mail
import logging
import os

# Setup logging
log_dir = ".logs"
os.makedirs(log_dir, exist_ok=True)
log_path = os.path.join(log_dir, "jobs.log")
logging.basicConfig(
    filename=log_path,
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)

def pipeline():
    """
    Master integration pipeline:
    - Fetch emails with valid attachments
    - Extract raw text from PDF
    - Send to LLM for metadata
    - Use vendor-specific regex for item extraction
    """
    logging.info("Starting pipeline to process invoices from email...")
    mailbox = mail.connect_to_mailbox()
    logging.info("Connected to mailbox, extracting attachments...")
    emails = mail.extract_attachments(mailbox)
    logging.info(f"Found {len(emails)} emails with attachments.")

    for email in emails:
        success = True
        logging.info(f"Processing email from {email['from_email']} with {len(email['filenames'])} attachments.")
        for filename in email["filenames"]:
            try:
                logging.info(f"Processing file: {filename}")
                process_invoice_file(filename)
                logging.info(f"File {filename} processed successfully.")
            except Exception as e:
                logging.error(f"Failed to process file {filename}: {e}")
                print(f"❌ Error: {e}")
                success = False
        if success:
            mail.send_reply(email["from_email"], "Invoice Received", "Your invoice(s) has been sent for processing.")
            logging.info(f"Reply sent to {email['from_email']} for successful processing.")
        else:
            #mail.send_reply(email["from_email"], "Invoice Failed", "We were unable to process your invoice(s). Please try again.")
            logging.warning(f"Processing failed for email from {email['from_email']}. No success reply sent.")
            pass  
