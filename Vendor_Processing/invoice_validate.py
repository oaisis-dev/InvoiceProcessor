def validate_invoice_data(invoice_data: dict) -> bool:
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

    # Extract sections
    invoice_info = invoice_data.get("invoice_info", {})
    vendor_info = invoice_data.get("vendor_info", {})
    customer_info = invoice_data.get("customer_info", {})
    items = invoice_data.get("items", [])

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
    if not isinstance(items, list) or not items:
        print("❌ No line items found or items is not a list.")
        return False

    for idx, item in enumerate(items):
        if not isinstance(item, dict):
            print(f"❌ Line item #{idx + 1} is not a dictionary.")
            return False
        for field in required_item_fields:
            if field not in item or not str(item[field]).strip():
                print(f"❌ Missing line item field '{field}' in item #{idx + 1}")
                return False

    return True
# Example usage
if __name__ == "__main__":
    invoice_data = {
        # [Paste the test invoice_data dictionary here]
    }
    
    if validate_invoice_data(invoice_data):
        print("✅ Invoice data is valid.")
    else:
        print("❌ Invoice data is invalid.")
