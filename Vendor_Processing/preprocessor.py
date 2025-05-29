from . import sysco

def preprocess_vendor_data(vendor_name: str, raw_text: str) -> dict:
    vendor = vendor_name.lower().strip()

    if "sysco" in vendor:
        return sysco.preprocess(raw_text)
    else:
        return {
            "status": "unmatched_vendor",
            "vendor": vendor,
            "raw_text": raw_text
        }

'''
if __name__ == "__main__":
    raw = f"""                                                                                                                  
 D    1SCS   65 LB  SYS CLS HONEY PURE CLOVER GR A TSC JU PF4102  4361432 113.73          113.73                  
                                                                                                                  
 F    1 CS   13 GAL BLU BNY ICE CREAM VANILLA PRE 10070640050014  1225267  27.73           27.73                  
                                                                                                                  
 C    1 CS   652 OZ SMPLYOR JUICE ORANGE ORIG          A-0002625  7039838  31.99           31.99                  
                                                                                                                  
 F    1 CS   62 LB  MRS FRI LOBSTER MEAT SENSATIONS       004610  4488276  92.83           92.83                  
                                                                                                                  
 D    1 CS   619.6OZYELOWBD SAUCE HABANERO 100% NAT          261  3869124  39.29           39.29                  
                                                                                                                  
 D    1 CS   465 OZ KOGIBBQ SAUCE SWEET GARLIC TERIYAKI KG3262HG  7047517  48.24           48.24                  
                                                                                                                  
 C    1 CS   614 OZ INT DEL TOPPING COLD FOAM FRCH VAN    193067  7299972  25.32           25.32                  
                                                                                                                  
 F    1 CS   110 LB CLRSPRG TROUT FILET BNLS NAT 5-7OZ USA 46407  7056595  59.25           59.25                  
                                     GROUP TOTAL****                                     598.24             """
    print(raw)
    items = preprocess_vendor_data('sysco',raw)
    print(items)
'''
def validate_invoice_data(meta: dict, items: list) -> bool:
    """
    Validates whether all mandatory fields are present in the parsed invoice data.

    Args:
        meta (dict): Metadata dictionary (e.g., invoice number, date, total).
        items (list): List of line item dictionaries.

    Returns:
        bool: True if all required fields are present and non-empty, False otherwise.
    """
    required_meta_fields = [
        "invoice number", "invoice date", "total amt", "sub total",
        "tax", "miscillenoes charges", "vendor name", "vendor address",
        "customer name", "customer address"
    ]

    required_item_fields = ["description", "quantity number", "units", "size", "line item total price"]

    # Check metadata fields
    for field in required_meta_fields:
        if field not in meta or not str(meta[field]).strip():
            print(f"❌ Missing required metadata field: {field}")
            return False

    # Check line item fields
    if not items:
        print("❌ No line items found.")
        return False

    for idx, item in enumerate(items):
        for field in required_item_fields:
            if field not in item or not str(item[field]).strip():
                print(f"❌ Missing line item field '{field}' in item #{idx + 1}")
                return False

    return True
#"main.py"
from extract import extract_text_smart
from writer import write_invoice_files
from parser import parse_invoice_text
from preprocessor import validate_invoice_data
import os

def run_pipeline(pdf_path):
    print(f"📄 Processing: {pdf_path}")
    
    # 1. Extract text
    text = extract_text_smart(pdf_path)

    # 2. Parse extracted text
    meta, items = parse_invoice_text(text)

    # 3. Validate parsed data
    if not validate_invoice_data(meta, items):
        print(f"❌ Validation failed for: {pdf_path}. Skipping save.")
        return

    # 4. Save to Excel
    output_excel = "invoices/output.xlsx"
    write_invoice_files(meta, items, output_excel)
    print(f"✅ Successfully processed and saved: {pdf_path}")
"