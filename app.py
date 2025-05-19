import AI_Processing.gemini as gemini
import AI_Processing.gv as gvision
import Vendor_Processing.preprocessor as preprocessor
import Mail_Processing.mail as mail
from db.store_metadata import store_metadata
from db.store_lineitems import store_line_items
import fitz  #PyMuPDF
import os,csv
from collections import defaultdict
from File_Handling.autorotate import pdf_needs_rotation
import pandas as pd

def save_text_to_file(text: str, original_filename: str, folder="invoices/raw_texts") -> str:
    """
    Saves extracted text to a .txt file in the given folder.

    Args:
        text (str): The extracted invoice text.
        original_filename (str): The name of the original PDF file (used for naming).
        folder (str): Target folder to store the .txt file.

    Returns:
        str: Full path to the saved .txt file.
    """
    if not os.path.exists(folder):
        os.makedirs(folder)

    base_name = os.path.splitext(original_filename)[0]
    txt_filename = f"{base_name}.txt"
    full_path = os.path.join(folder, txt_filename)

    with open(full_path, "w", encoding="utf-8") as f:
        f.write(text)

    return full_path

def process_invoices(filename, folder="invoices/tmp"):
    """
    Extract readable text from a PDF file and return as a string.
    
    Args:
        filename (str): PDF filename (with extension)
        folder (str): Path to the folder where the file is stored

    Returns:
        str: Raw extracted text from the PDF
    """
    file_path = os.path.join(folder, filename)
    
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"File not found: {file_path}")
    
    try:
        '''
        doc = fitz.open(file_path)
        all_text = ""
        for page in doc:
            all_text += page.get_text()
        save_text_to_file(all_text,filename)
        return all_text.strip()
    '''
        all_text=gvision.extract_structured_text_with_google_vision2(file_path)
        save_text_to_file(all_text,filename)
        return all_text
    except Exception as e:
        print(f"Error reading PDF: {e}")
        return ""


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

def write_invoice_files(meta, items, output_excel="InvoiceData.xlsx"):
    invoice_number = meta.get("number", "UNKNOWN")

    filepath = os.path.join('output', output_excel)
    # 1. Line Items DataFrame
    line_items = []
    for item in items:
        item_row = {"invoice_number": invoice_number, **item}
        line_items.append(item_row)
    df_items = pd.DataFrame(line_items)

    # 2. Metadata DataFrame
    df_meta = pd.DataFrame([meta])

    # 3. Category Summary DataFrame
    category_totals = defaultdict(float)
    for item in items:
        category = item.get("category", "Uncategorized")
        total_price = float(item.get("extended_price", 0))
        category_totals[category] += total_price

    summary_rows = [{
        "invoice_number": invoice_number,
        "category": cat,
        "total_category_amount": round(total, 2)
    } for cat, total in category_totals.items()]
    df_summary = pd.DataFrame(summary_rows)

    # 4. Read existing sheets if file exists
    if os.path.exists(filepath):
        with pd.ExcelWriter(filepath, engine="openpyxl", mode="a", if_sheet_exists="overlay") as writer:
            book = writer.book
            sheetnames = book.sheetnames

            if "LineItems" in sheetnames:
                existing = pd.read_excel(filepath, sheet_name="LineItems")
                df_items = pd.concat([existing, df_items], ignore_index=True)

            if "Metadata" in sheetnames:
                existing = pd.read_excel(filepath, sheet_name="Metadata")
                df_meta = pd.concat([existing, df_meta], ignore_index=True)

            if "CategorySummary" in sheetnames:
                existing = pd.read_excel(filepath, sheet_name="CategorySummary")
                df_summary = pd.concat([existing, df_summary], ignore_index=True)

    # 5. Write updated DataFrames to Excel
    with pd.ExcelWriter(filepath, engine="openpyxl", mode="w") as writer:
        df_items.to_excel(writer, sheet_name="LineItems", index=False)
        df_meta.to_excel(writer, sheet_name="Metadata", index=False)
        df_summary.to_excel(writer, sheet_name="CategorySummary", index=False)

    print(f"✅ Invoice data appended to {output_excel}")

def pipeline():
    """
    Master integration pipeline:
    - Fetch emails with valid attachments
    - Extract raw text from PDF
    - Send to LLM for metadata
    - Use vendor-specific regex for item extraction
    """

    mailbox = mail.connect_to_mailbox()
    emails = mail.extract_attachments(mailbox)
    for email in emails:
        if email["file_paths"]:
            pr = True
            for filename in email["filenames"]:
                try:
                    raw_text = process_invoices(filename)
                    metadata = gemini.extract_invoice_metadata(raw_text)
                    items={}
                    if metadata['Vendor Information']['name']:
                        line_items = preprocessor.preprocess_vendor_data(metadata['Vendor Information']['name'],raw_text)
                        items = classify_items(line_items)
                        #db_id = store_metadata(metadata)
                        #stored_count = store_line_items(db_id, items)

                    ### for demo ###
                    meta={}
                    for k , v in metadata['Invoice Information'].items():
                        meta[k]=v
                    for k , v in metadata['Vendor Information'].items():
                        meta['vendor_'+str(k)]=v
                    for k , v in metadata['Customer Information'].items():
                        meta['customer_'+str(k)]=v
                    #print(meta)
                    write_invoice_files(meta, items)

                except Exception as e:
                    print('Error occurred -'+str(e))
                    pr = False
            if pr:
                #mail.mark_email_as_read(email['message_id'])
                mail.send_reply(email["from_email"], "Invoice Received", "Your invoice(s) has been sent for processing.")
            else:
                #mail.send_reply(email["from_email"], "Invoice Failed", "We were unable to process your invoice(s). Please try again.")
                pass

if __name__ == "__main__":
    #pipeline()
    
    ### TESTING ###
    file = "invoice_colormark.pdf"
    '''
    if pdf_needs_rotation(file):
        data = gemini.vertical_file_handling(file)
        print(data.keys())
        metadata = {'Invoice Information':data['Invoice Information'],'Vendor Information':data['Vendor Information'],'Customer Information':data['Customer Information']}
        line_items = data['line_items']
    else:
        raw_text = process_invoices(file)
        metadata = gemini.extract_invoice_metadata(raw_text)
        if metadata['Vendor Information']['name']:
            line_items = preprocessor.preprocess_vendor_data(metadata['Vendor Information']['name'],raw_text)
    '''
    #print(raw_text)
    #print(metadata)
    raw_text = process_invoices(file)
    data = gemini.extract_data(raw_text)
    print(data)
    metadata = {'Invoice Information':data['Invoice Information'],'Vendor Information':data['Vendor Information'],'Customer Information':data['Customer Information']}
    line_items = data['line_items']
    meta={}
    for k , v in metadata['Invoice Information'].items():
        meta[k]=v
    for k , v in metadata['Vendor Information'].items():
        meta['vendor_'+str(k)]=v
    for k , v in metadata['Customer Information'].items():
        meta['customer_'+str(k)]=v
    #print(meta)
    items = classify_items(line_items)
    fieldnames = list(meta.keys()) + list(items[0].keys())
    #print(metadata)
    #print(len(line_items))
    write_invoice_files(meta, items)
    