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
