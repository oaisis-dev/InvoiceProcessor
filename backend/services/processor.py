# services/processor.py
import logging
import os

import AI_Processing.gemini as gemini
import AI_Processing.gv as gvision
import File_Handling.file_handling as file_handling
import Vendor_Processing.preprocessor as preprocessor
from db.store_lineitems import store_line_items
from db.store_metadata import store_metadata
from File_Handling.autorotate import auto_rotate, pdf_needs_rotation
from Vendor_Processing.preprocessor import validate_invoice_data

# Setup logging
log_dir = ".logs"
os.makedirs(log_dir, exist_ok=True)
log_path = os.path.join(log_dir, "processor.log")
logging.basicConfig(
    filename=log_path,
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)

def classify_items(items):
    logging.info("Classifying items using Gemini LLM")
    desc = [{"description": item["description"], "item_code": item["code"]} for item in items]
    cl = gemini.classify_descriptions_with_llm(desc)
    print(cl)
    has_none_code = any(item.get("code") is None for item in items)

    def _extract_categories(classification, count):
        if isinstance(classification, dict):
            values = list(classification.values())
        elif hasattr(classification, "items"):
            raw_items = list(classification.items())
            if raw_items and isinstance(raw_items[0], tuple) and len(raw_items[0]) == 2:
                values = [value for _, value in raw_items]
            else:
                values = list(raw_items)
        else:
            values = []

        if len(values) < count:
            values.extend(["uncategorized"] * (count - len(values)))
        return values

    if has_none_code:
        values = _extract_categories(cl, len(items))
        for index, item in enumerate(items):
            item["category"] = values[index]
    else:
        for item in items:
            if isinstance(cl, dict):
                item["category"] = cl.get(str(item.get("code")), "uncategorized")
            else:
                item["category"] = "uncategorized"
    logging.info("Items classified successfully")
    try:
        return preprocessor.account_mapping(items)
    except FileNotFoundError as exc:
        logging.warning("Account mapping skipped: %s", exc)
        return items


def process_invoice_file(filename, folder="invoices/tmp"):
    """
    - Extract raw text from PDF
    - Send to LLM for metadata
    - Use vendor-specific validation if necessary
    - categorize using LLM
    - store in DB
    - map accounts and id's as per api client
    - send to api client
    """
    logging.info(f"Processing invoice file: {filename} in folder: {folder}")
    file_path = os.path.join(folder, filename)

    # Check if PDF needs rotation and rotate if necessary
    if os.path.exists(file_path) and pdf_needs_rotation(filename, folder=folder):
        logging.info(f"Rotating PDF file: {filename}")
        if auto_rotate(filename, folder=folder):
            logging.info(f"Rotated of {filename} successful")
        else:
            logging.info(f"Rotation of {filename} unsuccessful")
    # Send file to Google Vision
    raw_text = gvision.extract_structured_text_with_google_vision2(file_path)
    logging.info(f"Extracted data from invoice file - {filename}")

    # Send raw data to gemini
    data = gemini.extract_data(raw_text)
    logging.info(f"Structured data from invoice file - {filename}")

    # verify output of gemini and stop processing if values are missing
    if not validate_invoice_data(data):
        return False


    metadata = {
        'Invoice Information': data['Invoice Information'],
        'Vendor Information': data['Vendor Information'],
        'Customer Information': data['Customer Information']
    }

    line_items = data['line_items']

    # Classify items according to categories and map accounts
    items = classify_items(line_items)


    # Flatten the data to store on file
    meta = {}
    for k, v in metadata['Invoice Information'].items():
        meta[k] = v
    for k, v in metadata['Vendor Information'].items():
        meta['vendor_' + str(k)] = v
    for k, v in metadata['Customer Information'].items():
        meta['customer_' + str(k)] = v

    output_excel = os.path.join(folder, f"{os.path.splitext(filename)[0]}.xlsx")
    file_handling.write_invoice_files(meta, items, output_excel)



    # Store data in DB
    ins_id = store_metadata(metadata,raw_text)
    uid = str(ins_id)
    store_line_items(uid, items)
    logging.info(f"Metadata stored for invoice: {filename}")

    '''
    # send to api
    send_invoice(convert_to_api_dict(data))
    '''
    return True
