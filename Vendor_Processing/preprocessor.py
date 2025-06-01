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

def account_mapping(line_items, mapping_file='config/AccountsMapping.csv'):
    """
    Maps 'account' and 'subAccount' fields to each line item based on its 'category'.

    Args:
        line_items (list): List of dictionaries with a 'category' field.
        mapping_file (str): Path to the account mapping CSV file.

    Returns:
        list: Updated line_items with 'account' and 'subAccount' as integers.
    """
    if not os.path.exists(mapping_file):
        raise FileNotFoundError(f"Mapping file not found: {mapping_file}")

    # Load mapping from CSV
    mapping = {}
    with open(mapping_file, 'r', newline='', encoding='utf-8') as csvfile:
        reader = csv.DictReader(csvfile)
        for row in reader:
            category = row.get("category", "").strip()
            account = row.get("account", "").strip()
            sub = row.get("Sub", "").strip()
            if category and account and sub:
                try:
                    mapping[category] = {
                        "account": int(acc) if acc.isdigit() else acc,
                        "subAccount": int(sub) if sub.isdigit() else sub
                    }
                except ValueError:
                    print(f"⚠️ Skipped mapping row with invalid account/subAccount: {row}")

    # Assign mappings to line items
    for item in line_items:
        category = item.get("category")
        if category in mapping:
            item["account"] = mapping[category]["account"]
            item["subAccount"] = mapping[category]["subAccount"]
        else:
            item["account"] = None
            item["subAccount"] = None

    return line_items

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
def validate_invoice_data(invoice_info: dict, vendor_info: dict, customer_info: dict, items: list) -> bool:
    """
    Validates whether all mandatory fields are present in the structured invoice data.

    Args:
        invoice_info (dict): Dictionary containing invoice metadata.
        vendor_info (dict): Dictionary containing vendor metadata.
        customer_info (dict): Dictionary containing customer metadata.
        items (list): List of line item dictionaries.

    Returns:
        bool: True if all required fields are present and non-empty, False otherwise.
    """

    required_invoice_fields = [
        "number", "date", "due_date", "purchase_order", "subtotal", "tax",
        "total", "terms", "manifest_number", "delivery_type", "driver"
    ]

    required_vendor_fields = [
        "name", "id", "address", "phone", "additional_info", "remit_to"
    ]

    required_customer_fields = [
        "name", "id", "address", "phone", "additional_info"
    ]

    required_item_fields = [
        "qty", "pack", "size", "unit", "description", "code", "unit_price", "extended_price"
    ]

    # Validate invoice fields
    for field in required_invoice_fields:
        if field not in invoice_info or not str(invoice_info[field]).strip():
            print(f"❌ Missing required invoice_info field: {field}")
            return False

    # Validate vendor fields
    for field in required_vendor_fields:
        if field not in vendor_info or not str(vendor_info[field]).strip():
            print(f"❌ Missing required vendor_info field: {field}")
            return False

    # Validate customer fields
    for field in required_customer_fields:
        if field not in customer_info or not str(customer_info[field]).strip():
            print(f"❌ Missing required customer_info field: {field}")
            return False

    # Validate line items
    if not items:
        print("❌ No line items found.")
        return False

    for idx, item in enumerate(items):
        for field in required_item_fields:
            if field not in item or not str(item[field]).strip():
                print(f"❌ Missing line item field '{field}' in item #{idx + 1}")
                return False

    return True
