import logging
from google.cloud import vision
from google.oauth2 import service_account
import fitz  # PyMuPDF
import os
import io
from PIL import Image
from collections import defaultdict
import numpy as np

log_dir = ".logs"
os.makedirs(log_dir, exist_ok=True)
log_path = os.path.join(log_dir, "gv.log")
logging.basicConfig(
    filename=log_path,
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)

creds_path = "config/mageproject-2d7eceb6bb7e.json"

def extract_text_with_google_vision(pdf_path, creds_path):
    logging.info(f"Starting text extraction for: {pdf_path}")
    credentials = service_account.Credentials.from_service_account_file(creds_path)
    client = vision.ImageAnnotatorClient(credentials=credentials)

    doc = fitz.open(pdf_path)
    extracted_text = []

    for i, page in enumerate(doc):
        logging.debug(f"Processing page {i+1}/{len(doc)}")
        pix = page.get_pixmap(dpi=300)
        img_bytes = pix.tobytes("png")
        image = vision.Image(content=img_bytes)

        response = client.document_text_detection(image=image)
        if response.error.message:
            logging.error(f"API Error on page {i + 1}: {response.error.message}")
            raise Exception(f"API Error on page {i + 1}: {response.error.message}")

        text = response.full_text_annotation.text.strip()
        extracted_text.append(text)

    doc.close()
    logging.info(f"Completed text extraction for: {pdf_path}")
    return "\n".join(extracted_text).strip()

def extract_structured_text_with_google_vision(pdf_path, creds_path):
    logging.info(f"Starting structured text extraction for: {pdf_path}")
    credentials = service_account.Credentials.from_service_account_file(creds_path)
    client = vision.ImageAnnotatorClient(credentials=credentials)

    doc = fitz.open(pdf_path)
    structured_output = []

    for i, page in enumerate(doc):
        logging.debug(f"Processing page {i+1}/{len(doc)}")
        pix = page.get_pixmap(dpi=300)
        img_bytes = pix.tobytes("png")
        image = vision.Image(content=img_bytes)

        response = client.document_text_detection(image=image)
        if response.error.message:
            logging.error(f"API Error on page {i + 1}: {response.error.message}")
            raise Exception(f"API Error on page {i + 1}: {response.error.message}")

        page_lines = []
        for page_data in response.full_text_annotation.pages:
            for block in page_data.blocks:
                for paragraph in block.paragraphs:
                    line_words = []
                    for word in paragraph.words:
                        word_text = ''.join([symbol.text for symbol in word.symbols])
                        y = word.bounding_box.vertices[0].y
                        x = word.bounding_box.vertices[0].x
                        line_words.append((y, x, word_text))

                    line_words.sort(key=lambda w: w[1])
                    if line_words:
                        line = ' '.join([w[2] for w in line_words])
                        page_lines.append((line_words[0][0], line))

        page_lines.sort(key=lambda l: l[0])
        structured_output.extend([line for _, line in page_lines])

    doc.close()
    logging.info(f"Completed structured text extraction for: {pdf_path}")
    return '\n'.join(structured_output).strip()

def extract_structured_text_with_google_vision2(pdf_path, row_tolerance=10, col_tolerance=25):
    logging.info(f"Starting grid-structured text extraction for: {pdf_path}")
    credentials = service_account.Credentials.from_service_account_file(creds_path)
    client = vision.ImageAnnotatorClient(credentials=credentials)

    doc = fitz.open(pdf_path)
    structured_output = []

    for i, page in enumerate(doc):
        logging.debug(f"Processing page {i+1}/{len(doc)}")
        pix = page.get_pixmap(dpi=300)
        img_bytes = pix.tobytes("png")
        image = vision.Image(content=img_bytes)

        response = client.document_text_detection(image=image)
        if response.error.message:
            logging.error(f"API Error on page {i + 1}: {response.error.message}")
            raise Exception(f"API Error on page {i + 1}: {response.error.message}")

        words = []
        for page_data in response.full_text_annotation.pages:
            for block in page_data.blocks:
                for paragraph in block.paragraphs:
                    for word in paragraph.words:
                        text = ''.join([s.text for s in word.symbols])
                        bbox = word.bounding_box.vertices
                        x = bbox[0].x
                        y = bbox[0].y
                        words.append((x, y, text))

        words.sort(key=lambda w: w[1])
        rows = []
        for x, y, text in words:
            placed = False
            for row in rows:
                if abs(row["y"] - y) <= row_tolerance:
                    row["words"].append((x, text))
                    placed = True
                    break
            if not placed:
                rows.append({"y": y, "words": [(x, text)]})

        for row in rows:
            row_words = row["words"]
            row_words.sort()
            columns = []
            for x, word in row_words:
                placed = False
                for col in columns:
                    if abs(col["x"] - x) <= col_tolerance:
                        col["words"].append(word)
                        placed = True
                        break
                if not placed:
                    columns.append({"x": x, "words": [word]})

            line = '    '.join(" ".join(col["words"]) for col in columns)
            structured_output.append(line)

    doc.close()
    logging.info(f"Completed grid-structured text extraction for: {pdf_path}")
    return '\n'.join(structured_output).strip()

def process_folder_with_vision_ocr(folder_path, creds_path, output_folder):
    logging.info(f"Starting batch OCR processing for folder: {folder_path}")
    os.makedirs(output_folder, exist_ok=True)
    pdf_files = [f for f in os.listdir(folder_path) if f.lower().endswith(".pdf")]

    for pdf_file in pdf_files:
        pdf_path = os.path.join(folder_path, pdf_file)
        logging.info(f"Processing file: {pdf_path}")
        try:
            text = extract_structured_text_with_google_vision2(pdf_path, creds_path)

            base_name = os.path.splitext(pdf_file)[0] + ".txt"
            out_path = os.path.join(output_folder, base_name)
            with open(out_path, "w", encoding="utf-8") as f:
                f.write(text)
            logging.info(f"Saved structured output to: {out_path}")
        except Exception as e:
            logging.error(f"Failed to process {pdf_path}: {str(e)}")

'''
# Example usage
if __name__ == "__main__":
    folder = "invoices/tmp"
    output = "invoices/struct_texts"
    process_folder_with_vision_ocr(folder, creds_path, output)
'''
