import io
import logging
import os

import fitz  # PyMuPDF
import pytesseract
from autorotate import auto_rotate  # External helper returns whether rotation was done
from PIL import Image

log_dir = ".logs"
os.makedirs(log_dir, exist_ok=True)
log_path = os.path.join(log_dir, "text_extractor.log")
logging.basicConfig(
    filename=log_path,
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)

pytesseract.pytesseract.tesseract_cmd = r"C:\Program Files\Tesseract-OCR\tesseract.exe"

def save_text_to_file(text: str, original_filename: str, folder="invoices/tmp") -> str:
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

    logging.info(f"Saved text to: {full_path}")
    return full_path

def try_get_text_with_fitz(pdf_path):
    """
    Attempts to extract text from PDF using PyMuPDF.
    """
    logging.info(f"Trying to extract text with PyMuPDF: {pdf_path}")
    doc = fitz.open(pdf_path)
    all_text = ""
    suspicious_pages = 0

    for page in doc:
        text = page.get_text().strip()
        all_text += text + "\n"

        blocks = page.get_text("blocks")
        narrow_blocks = []
        for b in blocks:
            try:
                width = float(b[2]) - float(b[0])
                height = float(b[4])
                if width < 100 and height > 10:
                    narrow_blocks.append(b)
            except Exception:
                continue

        if len(narrow_blocks) > 10 or len(text) < 50:
            suspicious_pages += 1

    confidence = 1.0 - (suspicious_pages / len(doc))
    doc.close()
    logging.info(f"Text extraction confidence: {confidence:.2f}")
    return all_text.strip(), confidence

def extract_text_with_ocr(pdf_path):
    """
    Extracts text from PDF using OCR (Tesseract).
    """
    logging.info(f"Extracting text with OCR: {pdf_path}")
    doc = fitz.open(pdf_path)
    extracted = []

    for i, page in enumerate(doc):
        logging.debug(f"Processing page {i+1}")
        pix = page.get_pixmap(dpi=300)
        img = Image.open(io.BytesIO(pix.tobytes("png")))
        text = pytesseract.image_to_string(img)
        extracted.append(text.strip())

    doc.close()
    logging.info("OCR extraction complete.")
    return "\n".join(extracted).strip()

def extract_text_smart(pdf_path):
    """
    Automatically handles rotation and chooses the best text extraction method.
    """
    logging.info(f"Starting smart extraction for: {pdf_path}")
    print(f"📄 Checking orientation: {pdf_path}")
    was_rotated = auto_rotate(pdf_path)

    if was_rotated:
        print("🔄 Page was rotated → using OCR")
        logging.info("Page was rotated → using OCR")
        raw_text = extract_text_with_ocr(pdf_path)
    else:
        print("📄 Not rotated → using PyMuPDF")
        logging.info("Page not rotated → using PyMuPDF")
        raw_text, _ = try_get_text_with_fitz(pdf_path)

    save_text_to_file(raw_text, os.path.basename(pdf_path))
    return raw_text

'''
# Example usage
if __name__ == "__main__":
    pdf = "invoices/tmp/Invoice_1666696_File_93774.pdf"
    final_text = extract_text_smart(pdf)
    print("\n📄 Extracted Text:\n", final_text[:1000])
'''
