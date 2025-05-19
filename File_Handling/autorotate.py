import fitz  # PyMuPDF
import os

def check_page_rotations(pdf_path):
    """
    Returns a list of page rotations in degrees.
    """
    doc = fitz.open(pdf_path)
    rotations = [page.rotation for page in doc]
    doc.close()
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

    return vertical_blocks > horizontal_blocks

def pdf_needs_rotation(filename,folder='invoices/tmp'):
    """
    Returns True if the majority of pages in the PDF need rotation.
    """
    pdf_path = os.path.join(folder, filename)
    doc = fitz.open(pdf_path)
    pages_needing_rotation = 0

    for page in doc:
        if page.rect.height > page.rect.width or page_needs_rotation(page):
            pages_needing_rotation += 1

    desicion = pages_needing_rotation > len(doc) / 2
    doc.close()
    return desicion


def auto_rotate(filename,folder='invoices/tmp'):
    """
    Rotates all portrait pages to landscape (90° clockwise) if needed,
    based on visual layout but preserves text extractability.
    Replaces the original file if any rotation is applied.
    """
    pdf_path = os.path.join(folder, filename)
    doc = fitz.open(pdf_path)
    rotated = False

    for page in doc:
        rect = page.rect
        if rect.height > rect.width or page_needs_rotation(page):
            page.set_rotation((page.rotation + 90) % 360)
            rotated = True

    if rotated:
        temp_path = pdf_path.replace(".pdf", "_rotated_tmp.pdf")
        doc.save(temp_path)
        doc.close()
        os.replace(temp_path, pdf_path)
        print(f"✅ Rotated to landscape (text preserved): {pdf_path}")
        return True
    else:
        doc.close()
        print("✅ Already in landscape. No rotation needed.")
        return False

'''
# Example usage
if __name__ == "__main__":
    test_file = "invoices/tmp/Invoice_1668699_File_95433-1.pdf"
    #print("Detected Rotations:", check_page_rotations(test_file))
    print(pdf_needs_rotation(test_file))
    '''
