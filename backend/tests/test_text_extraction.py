import os

from File_Handling.file_handling import save_text_to_file


def test_save_text_to_file(tmp_path):
    test_text = "Sample invoice text for testing."
    test_filename = "test_invoice.pdf"

    output_path = save_text_to_file(test_text, test_filename, folder=tmp_path)

    assert os.path.exists(output_path)
    with open(output_path, "r", encoding="utf-8") as f:
        content = f.read()
    assert content == test_text

