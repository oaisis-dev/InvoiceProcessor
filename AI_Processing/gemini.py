import os
from google.ai.generativelanguage_v1beta.types import file
import google.generativeai as genai
from dotenv import load_dotenv
from typing import List, Dict
import json5
import re

# Load environment variables
load_dotenv()
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

# Configure Gemini
genai.configure(api_key=GEMINI_API_KEY)


def parse_llm_output(llm_response: str) -> dict:
    """
    Cleans and parses a Gemini LLM response formatted as a code block ('''json { ... }''').

    Args:
        llm_response (str): Raw LLM text output

    Returns:
        dict: Parsed JSON as a Python dictionary
    """
    #print(llm_response)
    # Remove ```json or '''json wrapper
    cleaned = re.sub(r"^(```|''')[jJ][sS][oO][nN]\s*", "", llm_response.strip())
    cleaned = re.sub(r"(```|''')$", "", cleaned.strip())
    #print(json.loads(cleaned))
    #cleaned = re.sub(r",\\s*([}\\]])", r"\\1", cleaned)
    try:
        return json5.loads(cleaned)
    except Exception as e:
        print("❌ JSON parsing error:", str(e))
        return {}


# Define structured prompt template
def extract_invoice_metadata(raw_text):
    prompt = f"""
        You are an intelligent invoice reader. Given the following raw OCR-extracted text from a PDF invoice, extract the key invoice metadata in a structured JSON format.
        format:
        Invoice Information
        -	number
        -	date
        -	due_date
        -	purchase_order
        -	subtotal
        -	tax
        -	total
        -	terms
        -	manifest_number
        -	delivery_type
        -	driver
        Vendor Information
        -	name
        -	id
        -	address
        -	phone
        -	additional_info
        -	remit_to
        Customer Information
        -	name
        -	id
        -	address
        -	phone
        -	additional_info
        Text:
        """
    prompt += raw_text

    model = genai.GenerativeModel("models/gemini-1.5-flash")
    response = model.generate_content(prompt)
    return parse_llm_output(response.text)

def classify_descriptions_with_llm(items: List[Dict[str, str]]) -> Dict[str, str]:
    """
    Classify a list of product descriptions into predefined categories.
    
    Args:
        items (List[Dict]): Each dict must have 'description' and 'item_code'

    Returns:
        Dict[str, str]: { item_code: category }
    """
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

    # Format the block for the prompt
    desc_block = "\n".join(
        f"{item['item_code']} : {item['description']}" for item in items
    )

    prompt = prompt_template.format(desc_block=desc_block)

    model = genai.GenerativeModel("models/gemini-1.5-flash")
    response = model.generate_content(prompt)

    try:
        # The LLM is expected to return a JSON-style mapping { item_code: category }
        return parse_llm_output(response.text)
    except Exception as e:
        print("❌ Error parsing LLM response:", e)
        return {}

def vertical_file_handling(pdf_file,folder='invoices/tmp'):
    prompt_template=f'''you are an intelligent invoice data segregator, your task is to read the raw text and extract the key invoice metadata and find the line items and ouput in structured json format. Output should contain a json of following data -
        Invoice Information
        -	number
        -	date
        -	due_date
        -	purchase_order
        -	subtotal
        -	tax
        -	total
        -	terms
        -	manifest_number
        -	delivery_type
        -	driver
        Vendor Information
        -	name
        -	id
        -	address
        -	phone
        -	additional_info
        -	remit_to
        Customer Information
        -	name
        -	id
        -	address
        -	phone
        -	additional_info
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
    with open(pdf_path, "rb") as f:
        file_data = f.read()

    model = genai.GenerativeModel("models/gemini-1.5-flash")
    response = model.generate_content([
        {"text": prompt_template},
        {"mime_type": "application/pdf", "data": file_data}
    ])

    try:
        # The LLM is expected to return a JSON-style mapping { item_code: category }
        return parse_llm_output(response.text)
    except Exception as e:
        print("❌ Error parsing LLM response:", e)
        return {}

def extract_data(raw_text):
    prompt_template=f'''you are an intelligent invoice data segregator, your task is to read the raw text and extract the key invoice metadata and find the line items and ouput in structured json format. Output should contain a json of following data -
        Invoice Information
        -	number
        -	date
        -	due_date
        -	purchase_order
        -	subtotal
        -	tax
        -	total
        -	terms
        -	manifest_number
        -	delivery_type
        -	driver
        Vendor Information
        -	name
        -	id
        -	address
        -	phone
        -	additional_info
        -	remit_to
        Customer Information
        -	name
        -	id
        -	address
        -	phone
        -	additional_info
        line_items
        - qty(number),pack(number),size(number),unit(LB,OZ etc.),description(alphanumeric),code(alphanumeric),unit_price(float),extended_price(float).
        NOTE: if a line item has "T/WT =" then replace size value with the value of T/WT value.
        '''

    prompt = prompt_template+raw_text
    model = genai.GenerativeModel("models/gemini-1.5-flash")
    response = model.generate_content(prompt)
    return parse_llm_output(response.text)

'''
# Example usage
if __name__ == "__main__":
    #print(classify_descriptions_with_llm(['SYS CLS HONEY PURE CLOVER GR A TSC JU PF4102']))
    print(vertical_file_handling(r'E:\ActualDrive\_Projects\IPU\IPU\invoices\tmp\Invoice_1666696_File_93774.pdf'))
'''