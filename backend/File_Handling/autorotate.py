import logging
import os

import fitz  # PyMuPDF

log_dir = ".logs"
os.makedirs(log_dir, exist_ok=True)
log_path = os.path.join(log_dir, "autorotate.log")
logging.basicConfig(
    filename=log_path,
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)
def check_page_rotations(pdf_path):
    """
    Returns a list of page rotations in degrees.
    """
    logging.info(f"Checking page rotations for: {pdf_path}")
    doc = fitz.open(pdf_path)
    rotations = [page.rotation for page in doc]
    doc.close()
    logging.info(f"Page rotations: {rotations}")
    return rotations

def page_needs_rotation(page):
    """
    Analyze text layout to determine if rotation is needed.
    Returns True if majority of text blocks are vertically oriented.
    """
    vertical_blocks = 0
    horizontal_blocks = 0

    for block in page.get_text("dict")["blocks"]:
        if block["type"] != 0:
            continue  # skip images or non-text blocks

        for line in block.get("lines", []):
            for span in line.get("spans", []):
                bbox = span.get("bbox", [])
                if len(bbox) != 4:
                    continue
                x0, y0, x1, y1 = bbox
                width = abs(x1 - x0)
                height = abs(y1 - y0)
                if height > width:
                    vertical_blocks += 1
                else:
                    horizontal_blocks += 1

    needs_rotation = vertical_blocks > horizontal_blocks
    logging.debug(f"Page needs rotation: {needs_rotation} (Vertical: {vertical_blocks}, Horizontal: {horizontal_blocks})")
    return needs_rotation

def pdf_needs_rotation(filename, folder='invoices/tmp'):
    """
    Returns True if the majority of pages in the PDF need rotation.
    """
    pdf_path = os.path.join(folder, filename)
    logging.info(f"Checking if PDF needs rotation: {pdf_path}")
    doc = fitz.open(pdf_path)
    pages_needing_rotation = 0

    for i, page in enumerate(doc):
        if page.rect.height > page.rect.width or page_needs_rotation(page):
            pages_needing_rotation += 1
            logging.debug(f"Page {i+1} marked for rotation")

    decision = pages_needing_rotation > len(doc) / 2
    doc.close()
    logging.info(f"PDF rotation needed: {decision} (Pages needing rotation: {pages_needing_rotation}/{len(doc)})")
    return decision

def auto_rotate(filename, folder='invoices/tmp'):
    """
    Rotates all portrait pages to landscape (90° clockwise) if needed,
    based on visual layout but preserves text extractability.
    Replaces the original file if any rotation is applied.
    """
    pdf_path = os.path.join(folder, filename)
    logging.info(f"Starting auto-rotation for: {pdf_path}")
    doc = fitz.open(pdf_path)
    rotated = False

    for i, page in enumerate(doc):
        rect = page.rect
        if rect.height > rect.width or page_needs_rotation(page):
            page.set_rotation((page.rotation + 90) % 360)
            rotated = True
            logging.debug(f"Page {i+1} rotated")

    if rotated:
        temp_path = pdf_path.replace(".pdf", "_rotated_tmp.pdf")
        doc.save(temp_path)
        doc.close()
        os.replace(temp_path, pdf_path)
        logging.info(f"✅ Rotated to landscape and saved: {pdf_path}")
        return True
    else:
        doc.close()
        logging.info("✅ Already in landscape. No rotation applied.")
        return False

'''
# Example usage
if __name__ == "__main__":
    test_file = "invoices/tmp/Invoice_1668699_File_95433-1.pdf"
    # print("Detected Rotations:", check_page_rotations(test_file))
    print(pdf_needs_rotation(test_file))
'''
