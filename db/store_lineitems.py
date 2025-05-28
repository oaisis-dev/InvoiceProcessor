from db.connection import db
import logging
import os

# Setup logging
log_dir = ".logs"
os.makedirs(log_dir, exist_ok=True)
log_path = os.path.join(log_dir, "store_lineitems.log")
logging.basicConfig(
    filename=log_path,
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)

def store_line_items(invoice_id: str, items: list[dict]) -> int:
    """
    Stores line items for a given invoice_id.
    Returns the number of items stored.
    """
    logging.info(f"Storing {len(items)} line items for invoice_id: {invoice_id}")
    collection = db["invoice_lineitems"]
    for item in items:
        item["invoice_id"] = invoice_id
    result = collection.insert_many(items)
    logging.info(f"Inserted {len(result.inserted_ids)} line items for invoice_id: {invoice_id}")
    return len(result.inserted_ids)

def store_invoice_raw_text(invoice_id: str, raw_text: str, metadata: dict = None) -> str:
    """
    Stores the extracted raw text and optional metadata for a given invoice_id.
    Returns the inserted document's ID.
    """
    logging.info(f"Storing raw text for invoice_id: {invoice_id} with metadata: {metadata}")
    collection = db["invoice_rawtext"]
    doc = {
        "invoice_id": invoice_id,
        "raw_text": raw_text,
    }
    if metadata:
        doc.update(metadata)
    result = collection.insert_one(doc)
    logging.info(f"Inserted raw text for invoice_id: {invoice_id} with document id: {result.inserted_id}")
    return str(result.inserted_id)