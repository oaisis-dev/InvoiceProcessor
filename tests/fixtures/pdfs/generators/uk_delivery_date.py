"""Generate phase-0a-uk-delivery-date.pdf.

A UK-format invoice with:
- DD/MM/YYYY dates (disambiguates from US MM/DD via context).
- GBP currency, £ symbol, European digit grouping.
- `Delivery Date` field (used in Phase 5b as the org-added canonical field).
- `Driver Name` field (not in the hardcoded schema, surfaces via extra_fields).

Run:
    python tests/fixtures/pdfs/generators/uk_delivery_date.py

Output:
    tests/fixtures/pdfs/phase-0a-uk-delivery-date.pdf
"""

from __future__ import annotations

from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

OUTPUT = Path(__file__).resolve().parents[1] / "phase-0a-uk-delivery-date.pdf"


def _header_table() -> Table:
    data = [
        ["Metro Cash & Carry UK Ltd", ""],
        ["Vicarage Lane, London E15 4HJ", ""],
        ["VAT Reg: GB 432 109 876", ""],
        ["", ""],
        ["Invoice No.:", "INV-2026-0042"],
        ["Date:", "15/06/2026"],
        ["Due:", "15/07/2026"],
        ["Delivery Date:", "15/06/2026"],
        ["Driver Name:", "John D."],
        ["P.O. #:", "PO-2026-892"],
    ]
    t = Table(data, colWidths=[60 * mm, 80 * mm])
    t.setStyle(
        TableStyle(
            [
                ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 12),
                ("FONT", (0, 1), (-1, 3), "Helvetica", 9),
                ("FONT", (0, 4), (0, -1), "Helvetica-Bold", 10),
                ("FONT", (1, 4), (1, -1), "Helvetica", 10),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
                ("TOPPADDING", (0, 0), (-1, -1), 2),
            ]
        )
    )
    return t


def _customer_table() -> Table:
    data = [
        ["Bill To:", ""],
        ["Cozzini Brothers Restaurant Ltd", ""],
        ["42 Old Street, London EC1V 9BD", ""],
    ]
    t = Table(data, colWidths=[40 * mm, 100 * mm])
    t.setStyle(
        TableStyle(
            [
                ("FONT", (0, 0), (0, 0), "Helvetica-Bold", 10),
                ("FONT", (0, 1), (-1, -1), "Helvetica", 9),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
            ]
        )
    )
    return t


def _line_items_table() -> Table:
    header = ["Product Name", "Qty", "Unit Price", "Amount"]
    rows = [
        ["APRON BIB NO PKT SPUN", "12", "£3,34", "£40,08"],
        ["TEA TOWEL HERRINGBONE", "6", "£5,15", "£30,90"],
        ["CHEF JACKET WHITE XL", "4", "£24,50", "£98,00"],
    ]
    data = [header] + rows
    t = Table(data, colWidths=[80 * mm, 20 * mm, 25 * mm, 25 * mm])
    t.setStyle(
        TableStyle(
            [
                ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 9),
                ("FONT", (0, 1), (-1, -1), "Helvetica", 9),
                ("BACKGROUND", (0, 0), (-1, 0), colors.lightgrey),
                ("GRID", (0, 0), (-1, -1), 0.25, colors.grey),
                ("ALIGN", (1, 0), (-1, -1), "RIGHT"),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
            ]
        )
    )
    return t


def _summary_table() -> Table:
    data = [
        ["Subtotal:", "£168,98"],
        ["VAT 20%:", "£33,80"],
        ["Total:", "£202,78"],
    ]
    t = Table(data, colWidths=[120 * mm, 30 * mm])
    t.setStyle(
        TableStyle(
            [
                ("FONT", (0, 0), (-1, 1), "Helvetica", 10),
                ("FONT", (0, 2), (-1, 2), "Helvetica-Bold", 11),
                ("ALIGN", (1, 0), (1, -1), "RIGHT"),
                ("LINEABOVE", (0, 2), (-1, 2), 0.5, colors.black),
                ("TOPPADDING", (0, 2), (-1, 2), 4),
            ]
        )
    )
    return t


def build() -> None:
    doc = SimpleDocTemplate(
        str(OUTPUT),
        pagesize=A4,
        topMargin=20 * mm,
        bottomMargin=20 * mm,
        leftMargin=20 * mm,
        rightMargin=20 * mm,
    )
    styles = getSampleStyleSheet()
    story = [
        Paragraph("<b>INVOICE</b>", styles["Title"]),
        Spacer(1, 6 * mm),
        _header_table(),
        Spacer(1, 8 * mm),
        _customer_table(),
        Spacer(1, 8 * mm),
        _line_items_table(),
        Spacer(1, 6 * mm),
        _summary_table(),
        Spacer(1, 10 * mm),
        Paragraph("Payment terms: Net 30. Thank you for your business.", styles["Normal"]),
    ]
    doc.build(story)
    print(f"wrote {OUTPUT}")


if __name__ == "__main__":
    build()
