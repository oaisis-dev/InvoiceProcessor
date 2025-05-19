from db.connection import db

def store_metadata(metadata: dict) -> str:
    """
    Stores invoice metadata and returns inserted ID.
    """
    collection = db["invoice_metadata"]
    result = collection.insert_one(metadata)
    return str(result.inserted_id)
