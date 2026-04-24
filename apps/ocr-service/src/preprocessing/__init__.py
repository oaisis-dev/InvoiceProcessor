"""Preprocessing utilities that normalize incoming uploads into PDFs.

The rest of the OCR pipeline assumes PDF input. This package owns the
format-conversion entry point so parse/extraction code doesn't need to
know about Word documents or other formats.
"""

from src.preprocessing.docx_to_pdf import (
    DocxConversionError,
    convert_docx_bytes_to_pdf,
    is_docx_filename,
)

__all__ = [
    "DocxConversionError",
    "convert_docx_bytes_to_pdf",
    "is_docx_filename",
]
