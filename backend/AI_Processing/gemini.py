import logging
import os
import re
from typing import Dict, List

import google.generativeai as genai
import json5
from dotenv import load_dotenv

# Configure logging
log_dir = ".logs"
os.makedirs(log_dir, exist_ok=True)
log_path = os.path.join(log_dir, "gemini.log")
logging.basicConfig(
    filename=log_path,
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)

# Load environment variables
load_dotenv()
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
logging.info("Loaded GEMINI_API_KEY from environment variables.")
_CONFIGURED = False


def _is_test_mode() -> bool:
    return bool(os.getenv("PYTEST_CURRENT_TEST")) or os.getenv("INVOICE_TEST_MODE") == "1"


def _ensure_configured() -> None:
    global _CONFIGURED
    if _CONFIGURED or _is_test_mode():
        return
    if GEMINI_API_KEY:
        genai.configure(api_key=GEMINI_API_KEY)
        _CONFIGURED = True
        logging.info("Gemini API configured.")
    else:
        logging.info("Gemini API key missing; runtime calls will fail without configuration.")


def _stub_invoice_metadata() -> dict:
    return {
        "Invoice Information": {"number": "TEST-001", "date": "2025-01-01", "total": "0.00"},
        "Vendor Information": {"name": "Test Vendor", "address": "123 Test St"},
        "Customer Information": {"name": "Test Customer", "address": "456 Sample Ave"},
    }


def _stub_extract_data() -> dict:
    return {
        "Invoice Information": {
            "number": "TEST-001",
            "date": "2025-01-01",
            "subtotal": "0.00",
            "tax": "0.00",
            "total": "0.00",
        },
        "Vendor Information": {"name": "Test Vendor", "address": "123 Test St"},
        "Customer Information": {"name": "Test Customer", "address": "456 Sample Ave"},
        "line_items": [
            {
                "qty": "1",
                "size": "1",
                "unit": "EA",
                "description": "Test Item",
                "extended_price": "0.00",
            }
        ],
    }


def _stub_classification(items: List[Dict[str, str]]) -> Dict[str, str]:
    mapping: Dict[str, str] = {}
    for idx, item in enumerate(items):
        code = item.get("item_code") or f"ITEM-{idx+1}"
        mapping[str(code)] = "COS-OTHER"
    return mapping


def parse_llm_output(llm_response: str) -> dict:
    """
    Cleans and parses a Gemini LLM response formatted as a code block ('''json { ... }''').

    Args:
        llm_response (str): Raw LLM text output

    Returns:
        dict: Parsed JSON as a Python dictionary
    """
    logging.info("Parsing LLM response.")
    cleaned = re.sub(r"^(```|''')[jJ][sS][oO][nN]\s*", "", llm_response.strip())
    cleaned = re.sub(r"(```|''')$", "", cleaned.strip())
    try:
        parsed = json5.loads(cleaned)
        logging.info("LLM response successfully parsed.")
        return parsed
    except Exception as e:
        logging.error("❌ JSON parsing error: %s", str(e))
        return {}


def extract_invoice_metadata(raw_text):
    if _is_test_mode():
        return _stub_invoice_metadata()
    _ensure_configured()
    logging.info("Generating prompt for invoice metadata extraction.")
    prompt =  """
        You are an intelligent invoice reader. Given the following raw OCR-extracted text from a PDF invoice, extract the key invoice metadata in a structured JSON format.
        format:
        Invoice Information
        -    number
        -    date
        -    due_date
        -    purchase_order
        -    subtotal
        -    tax
        -    total
        -    terms
        -    manifest_number
        -    delivery_type
        -    driver
        Vendor Information
        -    name
        -    id
        -    address
        -    phone
        -    additional_info
        -    remit_to
        Customer Information
        -    name
        -    id
        -    address
        -    phone
        -    additional_info
        Text:
        """
    prompt += raw_text
    logging.info("Sending request to Gemini model.")
    model = genai.GenerativeModel("models/gemini-1.5-flash")
    response = model.generate_content(prompt)
    logging.info("Response received from Gemini.")
    return parse_llm_output(response.text)


def classify_descriptions_with_llm(items: List[Dict[str, str]]) -> Dict[str, str]:
    """
    Classify a list of product descriptions into predefined categories.

    Args:
        items (List[Dict]): Each dict must have 'description' and 'item_code'

    Returns:
        Dict[str, str]: { item_code: category }
    """
    if _is_test_mode():
        return _stub_classification(items)
    _ensure_configured()
    logging.info("Classifying product descriptions with LLM.")
    prompt_template = '''
        You are a product classification assistant. Your task is to assign each product description into one of the following categories:
        COS-SEAFOOD
        COS-KITCHEN ALCOHOL
        COS-N/A BEVERAGES
        COS-LIQUOR
        COS-BEER
        COS-WINE
        COS-BAR CONSUMABLES
        CARTAGE FEES
        COS-MEAT
        COS-POULTRY
        COS-PRODUCE
        COS-DAIRY
        COS-REBATES-FO0D
        COS-OTHER
        COS-MERCHANDISE
        UNIFORMS
        LINEN
        RESTAURANT SUPPLIES
        RESTAURANT SUPPLIES - PAPER PLASTIC
        RESTAURANT SUPPLIES - SMALLWARES
        RESTAURANT SUPPLIES - CHEMICALS
        TO GO SUPPLIES
        R&M <$1,000
        RECURRING MAINTENANCE
        REAL ESTATE & CONSTRUCTION
        MUSIC & ENTERTAINMENT
        BAR EXPENSES
        MISC EXPENSES
        WATER & SEWER
        ELECTRIC
        GAS
        SECURITY SERVICES
        WASTE/RENDERING SERVICES
        TELEPHONE
        PEST CONTROL
        OFFICE SUPPLIES
        DUES & SUBSCRIPTIONS
        TRAVEL-TRANSPORTATION
        TRAVEL-RENTAL CAR
        TRAVEL-LODGING
        TRAVEL-MEALS/EMPLOYEE
        TRAVEL/OTHER
        TEAM MEETINGS
        FOOD & ENTERTAINMENT
        POSTAGE/FREIGHT/COURIER
        MISC G&A
        CONSULTING SERVICES
        LEGAL FEES
        ACCOUNTING FEES
        OTHER PROFESSIONAL FEES
        LIQUOR TAXES & LICENSES
        RESEARCH & DEVELOPMENT
        RESEARCH AND DEVELOPMENT-FOO
        BUILDING MAINTENANCE AND REPAI
        EQUIPMENT RENTAL
        BASE RENT
        842 LEASE EXPENSE
        R/E CONTIGENT RENT
        R/E DEFERRED RENT
        R/E CAM
        R/E TAXES
        FRANCHISE ROYALTY
        BUILDING/PROPERTY INSURANCE
        LIABILITY INSURANCE
        WC INSURANCE
        OTHER INSURANCE
        INTEREST INCOME
        INTEREST EXPENSE
        LATE FEES

        Only respond with a JSON dictionary like:
        {{
        ItemCode1 : Category,
        ItemCode2 : Category
        }}
        NOTE: if any of the itemcodes is None, then set all itemcodes as serial numbers
        Descriptions to classify:
        {desc_block}
        '''
    desc_block = "\n".join(
        f"{item['item_code']} : {item['description']}" for item in items
    )

    prompt = prompt_template.format(desc_block=desc_block)
    logging.info("Formatted prompt for classification.")

    model = genai.GenerativeModel("models/gemini-1.5-flash")
    response = model.generate_content(prompt)
    logging.info("Response received from Gemini.")

    try:
        return parse_llm_output(response.text)
    except Exception as e:
        logging.error("❌ Error parsing LLM response: %s", str(e))
        return {}


def vertical_file_handling(pdf_file, folder='invoices/tmp'):
    logging.info("Processing vertical file: %s", pdf_file)
    prompt_template = '''you are an intelligent invoice data segregator, your task is to read the raw text and extract the key invoice metadata and find the line items and ouput in structured json format. Output should contain a json of following data -
        Invoice Information
        -    number
        -    date
        -    due_date
        -    purchase_order
        -    subtotal
        -    tax
        -    total
        -    terms
        -    manifest_number
        -    delivery_type
        -    driver
        Vendor Information
        -    name
        -    id
        -    address
        -    phone
        -    additional_info
        -    remit_to
        Customer Information
        -    name
        -    id
        -    address
        -    phone
        -    additional_info
        line_items
        - loc(letter),qty(number),ext(letter S or blank),cont(CS or blank),pack(number),size(number),unit(LB,OZ etc.),description(alphanumeric),code(number),unit_price(float),extended_price(float).
        NOTE: if a line item has "T/WT =" then replace size value with the value of T/WT value.

        Example -
        'Invoice Information':
        'number': '378082134',
        'date': '4/01/25',
        'due_date': None,
        'purchase_order': '1080849',
        'subtotal': '6704.30',
        'tax': '79.10',
        'total': '6783.40',
        'terms': 'Net 14',
        'manifest_number': '213557',
        'delivery_type': 'NORMAL DELIVERY',
        'driver': 'PEREZ'
        ,
        'Vendor Information':
        'name': 'SYSCO WEST TEXAS',
        'id': None,
        'address': 'P.O. BOX 5910\nLUBBOCK, TX  79408',
        'phone': None,
        'additional_info': None,
        'remit_to': None
        ,
        'Customer Information':
        'customer_name': 'TWIN RESTAURANT AMARILLO LLC',
        'customer_id': None,
        'address': '5151 BELT LINE RD STE 1200\nDALLAS            TX   75254 -7858',
        'phone': '806.747.2678',
        'additional_info': 'TWIN PEAKS AMARILLO\n2401 S SONCY RD\nAMARILLO         TX  79124-2300\nLUBBOCK, TX   79401-1502\nMA: TPSAM ANGELIA OSWALT\n972-905-7129\nSEAFOOD LICENSE #127540000953'
        ,
        line_items:[
        [
        loc:C,
        qty:2,
        ext:S,
        cont:CS,
        pack:6,
        size:5,
        unit:LB,
        description:LOL CHEESE GOLDEN VELVET  48775000034500,
        code:1012491,
        unit_price:70.78,
        extended_price:141.56,
        ]
        ]
        '''

    pdf_path = os.path.join(folder, pdf_file)
    try:
        with open(pdf_path, "rb") as f:
            file_data = f.read()
        logging.info("PDF file loaded successfully.")
    except Exception as e:
        logging.error("❌ Error reading PDF file: %s", str(e))
        return {}

    model = genai.GenerativeModel("models/gemini-1.5-flash")
    response = model.generate_content([
        {"text": prompt_template},
        {"mime_type": "application/pdf", "data": file_data}
    ])
    logging.info("Response received from Gemini for PDF.")

    try:
        return parse_llm_output(response.text)
    except Exception as e:
        logging.error("❌ Error parsing LLM response: %s", str(e))
        return {}


def extract_data(raw_text):
    if _is_test_mode():
        return _stub_extract_data()
    _ensure_configured()
    logging.info("Extracting data from raw text.")
    prompt_template = '''you are an intelligent invoice data segregator, your task is to read the raw text and extract the key invoice metadata and find the line items and ouput in structured json format. Output should contain a json of following data -
        Invoice Information
        -    number
        -    date
        -    due_date
        -    purchase_order
        -    subtotal
        -    misc_charges(includes all other charges visible in the invoice)
        -    tax
        -    total
        -    terms
        -    manifest_number
        -    delivery_type
        -    driver
        Vendor Information
        -    name
        -    id
        -    address
        -    phone
        -    additional_info
        -    remit_to
        Customer Information
        -    name
        -    id
        -    address
        -    phone
        -    additional_info
        line_items
        - qty(number),pack(number),size(number),unit(LB,OZ etc.),description(alphanumeric),code(alphanumeric),unit_price(float),extended_price(float).
        NOTE: if a line item has "T/WT =" then replace size value with the value of T/WT value.
        '''
    prompt = prompt_template + raw_text

    model = genai.GenerativeModel("models/gemini-1.5-flash")
    response = model.generate_content(prompt)
    logging.info("Response received from Gemini.")

    return parse_llm_output(response.text)
'''
if __name__ == "__main__":
    # Example usage
    filepath = "invoices/invoice_americanwasteremoval.txt"
    with open(filepath, 'r') as file:
        raw_text = file.read()
    invoice_data = extract_data(raw_text)
    print(invoice_data)
    '''
