from db.connection import db

log_dir = ".logs"
os.makedirs(log_dir, exist_ok=True)
log_path = os.path.join(log_dir, "store_metadata.log")
logging.basicConfig(
    filename=log_path,
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)

def store_metadata(metadata: dict) -> str:
    """
    Stores invoice metadata and returns inserted ID.
    """
    collection = db["invoice_metadata"]
    result = collection.insert_one(metadata)
    return str(result.inserted_id)

def store_metadata(metadata: dict, raw_text: str) -> str:
    """
    Stores invoice metadata and raw text in the database.
    
    Args:
        metadata (dict): Parsed invoice metadata.
        raw_text (str): Extracted raw text from the invoice.

    Returns:
        str: ID of the inserted document.
    """

    collection = db["invoice_metadata"]
    document = {
        "metadata": metadata,
        "raw_text": raw_text
    }
    result = collection.insert_one(document)
    logging.info(f"Inserted metadata for invoice : {metadata['Invoice Information']['number']}")
    return str(result.inserted_id)
