import fitz  # PyMuPDF
import logging
from google.cloud import vision
from google.oauth2 import service_account

# === Configuration ===
pdf_file = "sample.pdf"  # Replace with your actual PDF file
credentials_file = "service_account.json"  # Replace with your actual GCP service account

# === Logging Setup ===
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(levelname)s - %(message)s",
    handlers=[
        logging.FileHandler("gv.log"),
        logging.StreamHandler()
    ]
)

# === OCR Extraction Function ===
def extract_text_from_pdf(pdf_file, credentials_file):
    logging.info("Starting Google Vision OCR process...")

    # Authenticate with Google Vision
    logging.info("Authenticating with Google Cloud Vision API")
    credentials = service_account.Credentials.from_service_account_file(credentials_file)
    client = vision.ImageAnnotatorClient(credentials=credentials)

    # Open PDF file
    logging.info(f"Opening PDF file: {pdf_file}")
    doc = fitz.open(pdf_file)
    structured_text = []

    for i, page in enumerate(doc):
        logging.info(f"Rendering page {i + 1}")
        pix = page.get_pixmap(dpi=300)
        img_bytes = pix.tobytes("png")

        image = vision.Image(content=img_bytes)
        logging.info(f"Sending page {i + 1} to Google Vision API")
        response = client.document_text_detection(image=image)

        if response.error.message:
            logging.error(f"Error from Google Vision API on page {i + 1}: {response.error.message}")
            raise Exception(f"Google Vision API error: {response.error.message}")
        
        logging.info(f"Processing OCR response for page {i + 1}")
        words = []
        for pg in response.full_text_annotation.pages:
            for block in pg.blocks:
                for para in block.paragraphs:
                    for word in para.words:
                        text = ''.join(symbol.text for symbol in word.symbols)
                        bbox = word.bounding_box.vertices
                        x, y = bbox[0].x, bbox[0].y
                        words.append((x, y, text))
        logging.info(f"Found {len(words)} words on page {i + 1}")

        # Grouping words into rows
        words.sort(key=lambda w: w[1])  # sort by y
        row_tolerance = 10
        rows = []

        for x, y, text in words:
            added = False
            for row in rows:
                if abs(row["y"] - y) <= row_tolerance:
                    row["words"].append((x, text))
                    added = True
                    break
            if not added:
                rows.append({"y": y, "words": [(x, text)]})

        for row in rows:
            row["words"].sort(key=lambda w: w[0])  # sort by x
            line = ' '.join(word for _, word in row["words"])
            structured_text.append(line)

        logging.info(f"Page {i + 1} processed successfully.")

    doc.close()
    logging.info("Closed the PDF document after processing.")
    return '\n'.join(structured_text)

# === Main Execution ===
if __name__ == "__main__":
    logging.info("===== Starting GV OCR Script =====")
    try:
        result_text = extract_text_from_pdf(pdf_file, credentials_file)
        with open("output.txt", "w", encoding="utf-8") as f:
            f.write(result_text)
        logging.info("OCR result successfully saved to output.txt")
    except Exception as e:
        logging.exception("Exception occurred during OCR process")
    logging.info("===== GV OCR Script Completed =====")
