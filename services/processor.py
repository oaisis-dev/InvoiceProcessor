# services/processor.py
import pandas as pd
import AI_Processing.gemini as gemini
import Vendor_Processing.preprocessor as preprocessor
import File_Handling.autorotate as autorotate
import File_Handling.file_handling as file_handling
import AI_Processing.gv as gvision
from db.store_metadata import store_metadata
from db.store_lineitems import store_line_items

import os

def classify_items(items):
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
    return items

def process_invoice_file(filename, folder="invoices/tmp"):
    file_path = os.path.join(folder, filename)
    text = gvision.extract_structured_text_with_google_vision2(file_path)
    data = gemini.extract_data(text)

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

    items = classify_items(line_items)
    file_handling.write_invoice_files(meta, items)
