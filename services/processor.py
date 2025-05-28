# services/processor.py
import pandas as pd
import AI_Processing.gemini as gemini
import Vendor_Processing.preprocessor as preprocessor
import File_Handling.autorotate as autorotate
import File_Handling.file_handling as file_handling
import AI_Processing.gv as gvision
from db.store_metadata import store_metadata
from db.store_lineitems import store_line_items
from  File_Handling.autorotate import pdf_needs_rotation, auto_rotate
import os
import logging
import uuid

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
    desc = [{'description':item['description'],'item_code':item['code']} for item in items]
    cl = gemini.classify_descriptions_with_llm(desc)
    print(cl)
    if None in [item['code'] for item in items]:
        val=cl.items()
        for index,item in enumerate(items):
            item['category'] = val[index]
    else:
        for item in items:
            item['category'] = cl[str(item['code'])]
    logging.info("Items classified successfully")
    return items

def process_invoice_file(filename, folder="invoices/tmp"):
    logging.info(f"Processing invoice file: {filename} in folder: {folder}")
    file_path = os.path.join(folder, filename)
    # Check if PDF needs rotation and rotate if necessary
    if pdf_needs_rotation(filename):
        logging.info(f"Rotating PDF file: {filename}")
        auto_rotate(filename)
    text = gvision.extract_structured_text_with_google_vision2(file_path)
    data = gemini.extract_data(text)
    logging.info(f"Extracted data from invoice file - {filename}")

    metadata = {
        'Invoice Information': data['Invoice Information'],
        'Vendor Information': data['Vendor Information'],
        'Customer Information': data['Customer Information']
    }

    line_items = data['line_items']
    meta = {}

    for k, v in metadata['Invoice Information'].items():
        meta[k] = v
    for k, v in metadata['Vendor Information'].items():
        meta['vendor_' + str(k)] = v
    for k, v in metadata['Customer Information'].items():
        meta['customer_' + str(k)] = v

    store_metadata(meta)
    logging.info(f"Metadata stored for invoice: {filename}")
    items = classify_items(line_items)
    uid = str(uuid.uuid4())
    store_line_items(uid, items)
    logging.info(f"Line items stored for invoice: {filename}")  
    file_handling.write_invoice_files(meta, items)
    logging.info(f"Storing raw text for invoice: {filename}")
