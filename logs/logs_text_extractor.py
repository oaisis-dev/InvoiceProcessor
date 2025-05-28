import fitz  # PyMuPDF
from PIL import Image
import io
import os
import logging
from autorotate import auto_rotate  # External helper returns whether rotation was done
import pytesseract

# === Tesseract Path Setup ===
pytesseract.pytesseract.tesseract_cmd = r"C:\Program Files\Tesseract-OCR\tesseract.exe"

# === Logging Setup ===
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(levelname)s - %(message)s",
    handlers=[
        logging.FileHandler("text_extraction.log"),
        logging.StreamHandler()
    ]
)

def save_text_to_file(text: str, original_filename: str, folder="invoices/tmp") -> str:
    """
    Saves extracted text to a .txt file in the given folder.
    """
    if not os.path.exists(folder):
        os.makedirs(folder)
        logging.info(f"Created folder: {folder}")

    base_name = os.path.splitext(original_filename)[0]
    txt_filename = f"{base_name}.txt"
    full_path = os.path.join(folder, txt_filename)

    with open(full_path, "w", encoding="utf-8") as f:
        f.write(text)
    
    logging.info(f"Text saved to file: {full_path}")
    return full_path

def try_get_text_with_fitz(pdf_path):
    """
    Attempts to extract text from PDF using PyMuPDF.
    Returns (text, confidence).
    """
    logging.info(f"Trying direct text extraction with PyMuPDF for: {pdf_path}")
    doc = fitz.open(pdf_path)
    all_text = ""
    suspicious_pages = 0

    for i, page in enumerate(doc):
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
            except Exception as e:
                logging.warning(f"Block processing error on page {i + 1}: {e}")
                continue

        if len(narrow_blocks) > 10 or len(text) < 50:
            suspicious_pages += 1
            logging.info(f"Page {i + 1} marked suspicious: narrow blocks or low text")

    confidence = 1.0 - (suspicious_pages / len(doc))
    logging.info(f"Text extraction confidence: {confidence:.2f}")
    doc.close()
    return all_text.strip(), confidence

def extract_text_with_ocr(pdf_path):
    """
    Extracts text from PDF using OCR (Tesseract).
    """
    logging.info(f"Using OCR for PDF: {pdf_path}")
    doc = fitz.open(pdf_path)
    extracted = []

    for i, page in enumerate(doc):
        logging.info(f"Rendering page {i + 1} to image")
        pix = page.get_pixmap(dpi=300)
        img = Image.open(io.BytesIO(pix.tobytes("png")))

        logging.info(f"Running Tesseract OCR on page {i + 1}")
        text = pytesseract.image_to_string(img)
        extracted.append(text.strip())

    doc.close()
    logging.info("OCR extraction completed")
    return "\n".join(extracted).strip()

def extract_text_smart(pdf_path):
    """
    Chooses best method for text extraction based on orientation.
    """
    logging.info(f"Checking orientation for: {pdf_path}")
    was_rotated = auto_rotate(pdf_path)  # Should return True/False

    if was_rotated:
        logging.info("Page was rotated → using OCR")
        raw_text = extract_text_with_ocr(pdf_path)
    else:
        logging.info("Page not rotated → using PyMuPDF direct extraction")
        raw_text, _ = try_get_text_with_fitz(pdf_path)
    
    logging.info("Saving extracted text")
    save_text_to_file(raw_text, os.path.basename(pdf_path))
    return raw_text

# === Example Usage ===
if __name__ == "__main__":
    test_pdf = "invoices/tmp/Invoice_1666696_File_93774.pdf"
    try:
        logging.info("==== Starting text extraction ====")
        final_text = extract_text_smart(test_pdf)
        logging.info("==== Extraction complete ====")
        print("\n📄 Extracted Text (Preview):\n", final_text[:1000])
    except Exception as e:
        logging.exception("An error occurred during PDF text extraction")
