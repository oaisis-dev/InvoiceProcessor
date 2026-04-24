"""Convert .docx attachments to PDF before the extraction pipeline runs.

Uses LibreOffice headless (installed in the Docker image via
`apt-get install libreoffice-core libreoffice-writer`). Returns PDF bytes
so the caller can drop them in wherever the original PDF bytes would have
gone — no on-disk artifacts left behind.

Vendors almost always send PDFs. This path exists for:
  - Internal drafts forwarded to the ingestion mailbox as .docx
  - Small or low-tech vendors still working in Word

If LibreOffice is unavailable (local dev without the system dep),
DocxConversionError propagates — callers can surface a friendly error
to the user rather than silently skipping the file.
"""

from __future__ import annotations

import logging
import shutil
import subprocess
import tempfile
from pathlib import Path

logger = logging.getLogger(__name__)

# 2 minutes is comfortably above LibreOffice's typical conversion time
# (sub-10s for invoice-sized docs); the hard cap guards against a hung
# subprocess in case something goes wrong inside LibreOffice.
_CONVERSION_TIMEOUT_SECONDS = 120


class DocxConversionError(RuntimeError):
    """Raised when LibreOffice fails to produce a PDF from a .docx input."""


def is_docx_filename(filename: str) -> bool:
    """Cheap extension check — use before calling the converter to decide
    whether conversion is needed at all.
    """
    return filename.lower().endswith(".docx")


def _resolve_libreoffice_binary() -> str:
    """Return the LibreOffice binary path or raise if it's not installed.

    The apt package exposes both `libreoffice` and `soffice` — prefer
    `soffice` because it's the binary LibreOffice's own CLI docs use and
    is the more stable alias across Debian versions.
    """
    for candidate in ("soffice", "libreoffice"):
        path = shutil.which(candidate)
        if path:
            return path
    raise DocxConversionError(
        "LibreOffice is not installed — install libreoffice-core + "
        "libreoffice-writer in the OCR service image to enable docx "
        "conversion.",
    )


def convert_docx_bytes_to_pdf(docx_bytes: bytes, original_filename: str) -> bytes:
    """Convert a .docx byte payload to PDF bytes.

    Writes the input to a temporary directory, invokes LibreOffice headless
    to produce a sibling PDF, reads it back, and cleans up the temp dir.

    Raises DocxConversionError on any failure (timeout, non-zero exit,
    missing output file). The caller decides how to surface it.
    """
    binary = _resolve_libreoffice_binary()

    with tempfile.TemporaryDirectory(prefix="docx2pdf-") as workdir:
        work_path = Path(workdir)
        input_path = work_path / "input.docx"
        input_path.write_bytes(docx_bytes)

        logger.info(
            "docx_to_pdf.start filename=%s size=%d binary=%s",
            original_filename,
            len(docx_bytes),
            binary,
        )

        try:
            proc = subprocess.run(
                [
                    binary,
                    "--headless",
                    "--convert-to",
                    "pdf",
                    "--outdir",
                    str(work_path),
                    str(input_path),
                ],
                check=False,
                capture_output=True,
                timeout=_CONVERSION_TIMEOUT_SECONDS,
            )
        except subprocess.TimeoutExpired as exc:
            raise DocxConversionError(
                f"LibreOffice timed out after {_CONVERSION_TIMEOUT_SECONDS}s "
                f"converting {original_filename}",
            ) from exc

        if proc.returncode != 0:
            stderr = proc.stderr.decode("utf-8", errors="replace").strip()
            raise DocxConversionError(
                f"LibreOffice exited {proc.returncode} converting "
                f"{original_filename}: {stderr or '<no stderr>'}",
            )

        output_path = work_path / "input.pdf"
        if not output_path.exists():
            # Very rare — LibreOffice returned 0 but no PDF landed. Usually
            # indicates a corrupt input that LibreOffice silently skipped.
            raise DocxConversionError(
                f"LibreOffice reported success but produced no PDF for "
                f"{original_filename}",
            )

        pdf_bytes = output_path.read_bytes()
        logger.info(
            "docx_to_pdf.done filename=%s input_size=%d output_size=%d",
            original_filename,
            len(docx_bytes),
            len(pdf_bytes),
        )
        return pdf_bytes
