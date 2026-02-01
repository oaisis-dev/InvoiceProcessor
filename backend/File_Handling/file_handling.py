import logging
import os
from collections import defaultdict

import pandas as pd

log_dir = ".logs"
os.makedirs(log_dir, exist_ok=True)
log_path = os.path.join(log_dir, "file_handling.log")
logging.basicConfig(
    filename=log_path,
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)

def write_invoice_files(meta, items, output_excel):
    invoice_number = meta.get("number", "UNKNOWN")
    filepath = output_excel
    logging.info(f"Processing invoice number: {invoice_number}")

    # 1. Line Items DataFrame
    line_items = []
    for item in items:
        item_row = {"invoice_number": invoice_number, **item}
        line_items.append(item_row)
    df_items = pd.DataFrame(line_items)
    logging.debug(f"Line items DataFrame created with {len(df_items)} rows")

    # 2. Metadata DataFrame
    df_meta = pd.DataFrame([meta])
    logging.debug("Metadata DataFrame created")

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
    logging.debug("Category summary DataFrame created")

    # 4. Read existing sheets if file exists
    if os.path.exists(filepath):
        logging.info(f"Appending to existing Excel file: {filepath}")
        with pd.ExcelWriter(filepath, engine="openpyxl", mode="a", if_sheet_exists="overlay") as writer:
            book = writer.book
            sheetnames = book.sheetnames

            if "LineItems" in sheetnames:
                existing = pd.read_excel(filepath, sheet_name="LineItems")
                df_items = pd.concat([existing, df_items], ignore_index=True)
                logging.debug("Appended to LineItems sheet")

            if "Metadata" in sheetnames:
                existing = pd.read_excel(filepath, sheet_name="Metadata")
                df_meta = pd.concat([existing, df_meta], ignore_index=True)
                logging.debug("Appended to Metadata sheet")

            if "CategorySummary" in sheetnames:
                existing = pd.read_excel(filepath, sheet_name="CategorySummary")
                df_summary = pd.concat([existing, df_summary], ignore_index=True)
                logging.debug("Appended to CategorySummary sheet")

    # 5. Write updated DataFrames to Excel
    logging.info(f"Writing updated data to Excel file: {filepath}")
    with pd.ExcelWriter(filepath, engine="openpyxl", mode="w") as writer:
        df_items.to_excel(writer, sheet_name="LineItems", index=False)
        df_meta.to_excel(writer, sheet_name="Metadata", index=False)
        df_summary.to_excel(writer, sheet_name="CategorySummary", index=False)

    logging.info(f"✅ Invoice data written to {output_excel}")

def save_text_to_file(text: str, original_filename: str, folder="invoices/raw_texts") -> str:
    """
    Saves extracted text to a .txt file in the given folder.
    """
    if not os.path.exists(folder):
        os.makedirs(folder)
        logging.info(f"Created directory: {folder}")

    base_name = os.path.splitext(original_filename)[0]
    txt_filename = f"{base_name}.txt"
    full_path = os.path.join(folder, txt_filename)

    with open(full_path, "w", encoding="utf-8") as f:
        f.write(text)

    logging.info(f"Saved extracted text to file: {full_path}")
    return full_path
