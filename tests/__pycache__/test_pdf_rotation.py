import os
import fitz  # PyMuPDF
import unittest
from reportlab.lib.pagesizes import letter, landscape, portrait
from reportlab.pdfgen import canvas

# === Core Logic ===

def check_page_rotations(pdf_path):
    doc = fitz.open(pdf_path)
    rotations = [page.rotation for page in doc]
    doc.close()
    return rotations

def page_needs_rotation(page):
    vertical_blocks = 0
    horizontal_blocks = 0

    for block in page.get_text("dict")["blocks"]:
        if block["type"] != 0:
            continue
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

def pdf_needs_rotation(filename, folder):
    pdf_path = os.path.join(folder, filename)
    doc = fitz.open(pdf_path)
    pages_needing_rotation = 0

    for page in doc:
        if page.rect.height > page.rect.width or page_needs_rotation(page):
            pages_needing_rotation += 1

    decision = pages_needing_rotation > len(doc) / 2
    doc.close()
    return decision

def auto_rotate(filename, folder):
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
        return True
    else:
        doc.close()
        return False

# === Utility to create PDFs ===

def create_test_pdf(path, page_size, text="Hello World"):
    c = canvas.Canvas(path, pagesize=page_size)
    width, height = page_size
    c.drawString(width / 4, height / 2, text)
    c.save()

# === Tests ===

class TestPDFRotation(unittest.TestCase):
    folder = "test_pdfs"
    portrait_file = "portrait_sample.pdf"
    landscape_file = "landscape_sample.pdf"

    @classmethod
    def setUpClass(cls):
        os.makedirs(cls.folder, exist_ok=True)
        create_test_pdf(os.path.join(cls.folder, cls.portrait_file), portrait(letter))
        create_test_pdf(os.path.join(cls.folder, cls.landscape_file), landscape(letter))

    def test_check_page_rotations(self):
        path = os.path.join(self.folder, self.portrait_file)
        rotations = check_page_rotations(path)
        self.assertTrue(all(isinstance(r, int) for r in rotations))

    def test_pdf_needs_rotation_true(self):
        self.assertTrue(pdf_needs_rotation(self.portrait_file, self.folder))

    def test_pdf_needs_rotation_false(self):
        self.assertFalse(pdf_needs_rotation(self.landscape_file, self.folder))

    def test_auto_rotate_rotates_portrait(self):
        result = auto_rotate(self.portrait_file, self.folder)
        self.assertTrue(result)

    def test_auto_rotate_skips_landscape(self):
        result = auto_rotate(self.landscape_file, self.folder)
        self.assertFalse(result)

    @classmethod
    def tearDownClass(cls):
        for file in [cls.portrait_file, cls.landscape_file]:
            try:
                os.remove(os.path.join(cls.folder, file))
            except:
                pass
        try:
            os.rmdir(cls.folder)
        except:
            pass

# === Run tests ===
if __name__ == "__main__":
    unittest.main()
