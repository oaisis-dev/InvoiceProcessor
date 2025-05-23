from db.connection import db

def store_line_items(invoice_id: str, items: list[dict]) -> int:
    """
    Stores line items for a given invoice_id.
    Returns the number of items stored.
    """
    collection = db["invoice_lineitems"]
    for item in items:
        item["invoice_id"] = invoice_id
    result = collection.insert_many(items)
    return len(result.inserted_ids)

def store_invoice_raw_text(invoice_id: str, raw_text: str, metadata: dict = None) -> str:
    """
    Stores the extracted raw text and optional metadata for a given invoice_id.
    Returns the inserted document's ID.
    """
    collection = db["invoice_rawtext"]
    doc = {
        "invoice_id": invoice_id,
        "raw_text": raw_text,
    }
    if metadata:
        doc.update(metadata)
    result = collection.insert_one(doc)
    return str(result.inserted_id)