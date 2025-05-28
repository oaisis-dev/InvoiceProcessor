import unittest
import os
import shutil
from fpdf import FPDF
import gv  # This should be the file you are testing (gv.py)

# Constants for testing
RAW_TEXT = """AMERICAN    WASTE    REMOVAL    ,    INC    .    Invoice
502    CARMONY    ROAD    NE    Number    :    171109
ALBUQUERQUE    , NM    87107
Date    :    05    - Feb    - 2025
Voice    :    505-344-0177    P.O.    Number    :
Fax    :    505-343-8813
Job    Description    :    E    - MAIL
Toll    Free    :    800-585-4885
Order    Num    171109
Serviced    06    - Feb    - 2025
BILL    TO    :    2626    JOB    SITE
TWIN    PEAKS    TWIN    PEAKS
4441    THE    25    WAY    NE    4441    THE    25    WAY    NE
ALBUQUERQUE    ,    NM    87109    ALBUQUERQUE    ,    NM    87109
Quantity    ServiceType    Amount    Tax    Extension
1    CLEAN    GREASE    TRAP    $ 172.73    Yes    $ 172.73
1    FUEL    SURCHARGE    $ 5.00    No    $ 5.00
Taxable    Amount    Tax    Rate    Tax    Description    Subtotal    NonTaxed    :    $ 5.00
$ 172.73    6.1875    $ 10.69    Bernalillo    County
Subtotal    Taxable    :    $    172.73
Subtotal    Tax    :    $ 10.69
Payment    Terms    Payment    Adjustment    Late    Charge
Net    30    Days    $ 0.00    $ 0.00    $ 0.00    Please    Pay    :    $ 188.42
LARGE
SERVICE    AT    7:00    AM
DISPOSAL    SITE    :    AMERICAN    WASTE    REMOVAL    502    CARMONY    RD    NE    , ALBUQUERQUE    , NM    87107
From    :    Please    detach    here    and    return    the    bottom    portion    with    your    payment    .
TWIN    PEAKS
4441    THE    25    WAY    NE
Order    No.    Invoice    No.    Date    Amount    Due
ALBUQUERQUE    , NM    87109
171109    171109    05    - Feb    - 2025    $ 188.42
To    :
American    Waste    Removal    , Inc.
502    Carmony    Road    NE
Albuquerque    , NM    87107"""

# File paths
CREDS_PATH = "config/mageproject-2d7eceb6bb7e.json"
TEST_FOLDER = "test_folder_gv"
OUTPUT_FOLDER = "test_output_gv"
PDF_PATH = os.path.join(TEST_FOLDER, "temp_test_invoice.pdf")

# Create a PDF file from raw text
def create_test_pdf(text, path):
    pdf = FPDF()
    pdf.add_page()
    pdf.set_font("Arial", size=12)
    for line in text.split("\n"):
        pdf.cell(200, 10, txt=line, ln=True)
    pdf.output(path)

class TestGVMethods(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        # Create folders and test PDF
        os.makedirs(TEST_FOLDER, exist_ok=True)
        os.makedirs(OUTPUT_FOLDER, exist_ok=True)
        create_test_pdf(RAW_TEXT, PDF_PATH)

    def test_extract_text_with_google_vision(self):
        text = gv.extract_text_with_google_vision(PDF_PATH, CREDS_PATH)
        self.assertIn("AMERICAN", text)
        self.assertIn("Invoice", text)

    def test_extract_structured_text_with_google_vision(self):
        text = gv.extract_structured_text_with_google_vision(PDF_PATH, CREDS_PATH)
        self.assertIn("ServiceType", text)
        self.assertIn("Amount", text)

    def test_extract_structured_text_with_google_vision2(self):
        text = gv.extract_structured_text_with_google_vision2(PDF_PATH)
        self.assertIn("FUEL", text)
        self.assertIn("SURCHARGE", text)

    def test_process_folder_with_vision_ocr(self):
        gv.process_folder_with_vision_ocr(TEST_FOLDER, CREDS_PATH, OUTPUT_FOLDER)
        output_files = os.listdir(OUTPUT_FOLDER)
        self.assertTrue(any(f.endswith(".txt") for f in output_files))

    @classmethod
    def tearDownClass(cls):
        # Cleanup test files and folders
        shutil.rmtree(TEST_FOLDER)
        shutil.rmtree(OUTPUT_FOLDER)

if __name__ == "__main__":
    unittest.main()
