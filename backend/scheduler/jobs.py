# scheduler/jobs.py
import concurrent.futures
import logging
import os

import Mail_Processing.mail as mail
from services.processor import process_invoice_file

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
    - parallely process for all invoice files in single email
    - reply with processing response back to the email
    """
    logging.info("Starting pipeline to process invoices from email...")
    mailbox = mail.connect_to_mailbox()
    logging.info("Connected to mailbox, extracting attachments...")
    emails = mail.extract_attachments(mailbox)
    logging.info(f"Found {len(emails)} emails with attachments.")

    for email in emails:
        failed_files = []

        logging.info(f"Processing email from {email['from_email']} with {len(email['filenames'])} attachments.")

        def safe_process(filename):
            try:
                logging.info(f"Processing file: {filename}")
                process_invoice_file(filename)
                logging.info(f"File {filename} processed successfully.")
                return (filename, True)
            except Exception as e:
                logging.error(f"Failed to process file {filename}: {e}")
                return (filename, False)

        with concurrent.futures.ThreadPoolExecutor() as executor:
            results = list(executor.map(safe_process, email["filenames"]))

        for filename, status in results:
            if not status:
                failed_files.append(os.path.join("invoices/tmp", filename)) # Adjust path as needed

        if not failed_files:
            mail.send_reply(email["from_email"], "Invoice Received", "Your invoice(s) has been sent for processing.")
            logging.info(f"✅ Reply sent to {email['from_email']} for successful processing.")
        else:
            send_failures = os.getenv("SEND_FAILURE_EMAILS", "true").lower() in {"1", "true", "yes"}
            if send_failures:
                mail.send_reply(
                    to_email=email["from_email"],
                    subject="Invoice Failed",
                    body="Some invoice(s) could not be processed. See attached files for review.",
                    attachments=failed_files
                )
                logging.warning(
                    "⚠️ Processing failed for some files. Sent failure reply to %s.",
                    email["from_email"],
                )
