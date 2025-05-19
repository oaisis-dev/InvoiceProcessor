from google.cloud import vision
from google.oauth2 import service_account
import fitz  # PyMuPDF
import os
import io
from PIL import Image
from collections import defaultdict
import numpy as np
creds_path = "config/mageproject-2d7eceb6bb7e.json"

def extract_text_with_google_vision(pdf_path, creds_path):
    """
    Extracts text from each page of a PDF using Google Vision OCR.
    Args:
        pdf_path (str): path to the PDF file
        creds_path (str): path to service account JSON credentials
    Returns:
        str: Full extracted text from all pages
    """
    credentials = service_account.Credentials.from_service_account_file(creds_path)
    client = vision.ImageAnnotatorClient(credentials=credentials)

    doc = fitz.open(pdf_path)
    extracted_text = []

    for i, page in enumerate(doc):
        pix = page.get_pixmap(dpi=300)
        img_bytes = pix.tobytes("png")
        image = vision.Image(content=img_bytes)

        response = client.document_text_detection(image=image)
        if response.error.message:
            raise Exception(f"API Error on page {i + 1}: {response.error.message}")

        text = response.full_text_annotation.text.strip()
        extracted_text.append(text)

    doc.close()
    return "\n".join(extracted_text).strip()

def extract_structured_text_with_google_vision(pdf_path, creds_path):
    """
    Extracts text from each page of a PDF using Google Vision OCR.
    Reconstructs layout to match invoice structure as closely as possible.
    """
    credentials = service_account.Credentials.from_service_account_file(creds_path)
    client = vision.ImageAnnotatorClient(credentials=credentials)

    doc = fitz.open(pdf_path)
    structured_output = []

    for i, page in enumerate(doc):
        pix = page.get_pixmap(dpi=300)
        img_bytes = pix.tobytes("png")
        image = vision.Image(content=img_bytes)

        response = client.document_text_detection(image=image)
        if response.error.message:
            raise Exception(f"API Error on page {i + 1}: {response.error.message}")

        page_lines = []
        for page_data in response.full_text_annotation.pages:
            for block in page_data.blocks:
                for paragraph in block.paragraphs:
                    line_words = []
                    for word in paragraph.words:
                        word_text = ''.join([symbol.text for symbol in word.symbols])
                        # Use lower y-coordinates to group lines
                        y = word.bounding_box.vertices[0].y
                        x = word.bounding_box.vertices[0].x
                        line_words.append((y, x, word_text))

                    # Sort words horizontally
                    line_words.sort(key=lambda w: w[1])
                    if line_words:
                        line = ' '.join([w[2] for w in line_words])
                        page_lines.append((line_words[0][0], line))

        # Sort lines vertically
        page_lines.sort(key=lambda l: l[0])
        structured_output.extend([line for _, line in page_lines])

    doc.close()
    return '\n'.join(structured_output).strip()

def extract_structured_text_with_google_vision2(pdf_path, row_tolerance=10, col_tolerance=25):
    """
    Extracts text from each page of a PDF using Google Vision OCR.
    Reconstructs layout as a visual grid with accurate row and column structure.
    """
    credentials = service_account.Credentials.from_service_account_file(creds_path)
    client = vision.ImageAnnotatorClient(credentials=credentials)

    doc = fitz.open(pdf_path)
    structured_output = []

    for i, page in enumerate(doc):
        pix = page.get_pixmap(dpi=300)
        img_bytes = pix.tobytes("png")
        image = vision.Image(content=img_bytes)

        response = client.document_text_detection(image=image)
        if response.error.message:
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

        # Group into rows by Y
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

        # For each row, group into columns and format output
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
    return '\n'.join(structured_output).strip()

def process_folder_with_vision_ocr(folder_path, creds_path, output_folder):
    """
    Processes all PDF files in a folder with Google Vision OCR and saves each as a text file.
    """
    os.makedirs(output_folder, exist_ok=True)
    pdf_files = [f for f in os.listdir(folder_path) if f.lower().endswith(".pdf")]

    for pdf_file in pdf_files:
        pdf_path = os.path.join(folder_path, pdf_file)
        print(f"\n Processing: {pdf_path}")
        text = extract_structured_text_with_google_vision2(pdf_path, creds_path)

        base_name = os.path.splitext(pdf_file)[0] + ".txt"
        out_path = os.path.join(output_folder, base_name)
        with open(out_path, "w", encoding="utf-8") as f:
            f.write(text)
        print(f"Saved to: {out_path}")

'''
# Example usage
if __name__ == "__main__":
    
    folder = "invoices/tmp"
    output = "invoices/struct_texts"
    process_folder_with_vision_ocr(folder, creds, output)
'''