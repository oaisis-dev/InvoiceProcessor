from collections import defaultdict
import os
import pandas as pd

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