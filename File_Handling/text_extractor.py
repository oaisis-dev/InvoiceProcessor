import fitz  # PyMuPDF
from PIL import Image
import io
import os
from autorotate import auto_rotate  # External helper returns whether rotation was done
import pytesseract

pytesseract.pytesseract.tesseract_cmd = r"C:\Program Files\Tesseract-OCR\tesseract.exe"

def save_text_to_file(text: str, original_filename: str, folder="invoices/tmp") -> str:
    """
    Saves extracted text to a .txt file in the given folder.

    Args:
        text (str): The extracted invoice text.
        original_filename (str): The name of the original PDF file (used for naming).
        folder (str): Target folder to store the .txt file.

    Returns:
        str: Full path to the saved .txt file.
    """
    if not os.path.exists(folder):
        os.makedirs(folder)

    base_name = os.path.splitext(original_filename)[0]
    txt_filename = f"{base_name}.txt"
    full_path = os.path.join(folder, txt_filename)

    with open(full_path, "w", encoding="utf-8") as f:
        f.write(text)

    return full_path

def try_get_text_with_fitz(pdf_path):
    """
    Attempts to extract text from PDF using PyMuPDF.
    Returns (text, confidence).
    Confidence is estimated based on line width variation.
    """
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
    return all_text.strip(), confidence

def extract_text_with_ocr(pdf_path):
    """
    Extracts text from PDF using OCR (Tesseract) page by page.
    """
    doc = fitz.open(pdf_path)
    extracted = []

    for i, page in enumerate(doc):
        pix = page.get_pixmap(dpi=300)
        img = Image.open(io.BytesIO(pix.tobytes("png")))
        text = pytesseract.image_to_string(img)
        extracted.append(text.strip())

    doc.close()
    return "\n".join(extracted).strip()

def extract_text_smart(pdf_path):
    """
    Uses autorotation detection. If rotation was done, apply OCR.
    If not rotated, extract using PyMuPDF's get_text().
    """
    print(f"📄 Checking orientation: {pdf_path}")
    was_rotated = auto_rotate(pdf_path)  # Should return True/False

    if was_rotated:
        print("🔄 Page was rotated → using OCR")
        raw_text = extract_text_with_ocr(pdf_path)
    else:
        print("📄 Not rotated → using PyMuPDF")
        raw_text, _ = try_get_text_with_fitz(pdf_path)
        
    save_text_to_file(raw_text,os.path.basename(pdf_path))

'''
# Example usage
if __name__ == "__main__":
    pdf = "invoices/tmp/Invoice_1666696_File_93774.pdf"
    final_text = extract_text_smart(pdf)
    print("\n📄 Extracted Text:\n", final_text[:1000])
'''