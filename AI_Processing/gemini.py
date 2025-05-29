import os
import logging
from google.ai.generativelanguage_v1beta.types import file
import google.generativeai as genai
from dotenv import load_dotenv
from typing import List, Dict
import json5
import re

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    handlers=[
        logging.StreamHandler()
    ]
)

# Load environment variables
load_dotenv()
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

# Configure Gemini
genai.configure(api_key=GEMINI_API_KEY)


def parse_llm_output(llm_response: str) -> dict:
    """
    Cleans and parses a Gemini LLM response formatted as a code block ('''json { ... }''').
    """
    logging.debug("Parsing LLM output...")
    cleaned = re.sub(r"^(```|''')[jJ][sS][oO][nN]\s*", "", llm_response.strip())
    cleaned = re.sub(r"(```|''')$", "", cleaned.strip())

    try:
        parsed = json5.loads(cleaned)
        logging.info("✅ Successfully parsed LLM JSON output.")
        return parsed
    except Exception as e:
        logging.error("❌ JSON parsing error: %s", str(e))
        return {}


def extract_invoice_metadata(raw_text):
    logging.info("🔍 Extracting invoice metadata...")
    prompt = f"""
        You are an intelligent invoice reader...
        Text:
        """
    prompt += raw_text

    try:
        model = genai.GenerativeModel("models/gemini-1.5-flash")
        response = model.generate_content(prompt)
        logging.info("📤 LLM responded to invoice metadata extraction.")
        return parse_llm_output(response.text)
    except Exception as e:
        logging.error("❌ Error in extract_invoice_metadata: %s", str(e))
        return {}


def classify_descriptions_with_llm(items: List[Dict[str, str]]) -> Dict[str, str]:
    logging.info("🔍 Classifying product descriptions...")

    prompt_template = '''You are a product classification assistant...'''
    desc_block = "\n".join(
        f"{item['item_code']} : {item['description']}" for item in items
    )
    prompt = prompt_template.format(desc_block=desc_block)

    try:
        model = genai.GenerativeModel("models/gemini-1.5-flash")
        response = model.generate_content(prompt)
        logging.info("📤 LLM responded to product classification.")
        return parse_llm_output(response.text)
    except Exception as e:
        logging.error("❌ Error during classification: %s", str(e))
        return {}


def extract_data(raw_text):
    logging.info("🔍 Extracting full invoice data including line items...")
    prompt_template = '''you are an intelligent invoice data segregator...'''
    prompt = prompt_template + raw_text

    try:
        model = genai.GenerativeModel("models/gemini-1.5-flash")
        response = model.generate_content(prompt)
        logging.info("📤 LLM responded to extract_data.")
        return parse_llm_output(response.text)
    except Exception as e:
        logging.error("❌ Error in extract_data: %s", str(e))
        return {}
