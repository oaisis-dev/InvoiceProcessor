import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InvoiceWithLineItems } from "@/types/database";

vi.mock("@/lib/api-client", () => ({
  updateInvoice: vi.fn(),
}));

vi.mock("@/components/pdf-viewer", () => ({
  PdfViewer: ({ fileUrl }: { fileUrl: string | null }) => (
    <div data-testid="pdf-viewer">{fileUrl ?? "no-pdf"}</div>
  ),
}));

vi.mock("@/components/invoice-actions-bar", () => ({
  InvoiceActionsBar: () => <div data-testid="invoice-actions" />,
}));

vi.mock("@/components/email-context-banner", () => ({
  EmailContextBanner: () => null,
}));

vi.mock("@/components/duplicate-warning-banner", () => ({
  DuplicateWarningBanner: () => null,
}));

vi.mock("@/components/total-mismatch-banner", () => ({
  TotalMismatchBanner: () => null,
}));

import { updateInvoice } from "@/lib/api-client";
import { InvoiceReviewClient } from "./review-client";

const mockedUpdateInvoice = vi.mocked(updateInvoice);

function makeInvoice(): InvoiceWithLineItems {
  return {
    id: "inv-1",
    org_id: "org-1",
    location_id: null,
    status: "ready_for_review",
    processing_stage: null,
    source: "web_upload",
    vendor_name: "Sysco",
    invoice_number: "INV-001",
    invoice_date: "2026-01-15",
    total_amount: 120,
    original_filename: "invoice.pdf",
    stored_path: "invoices/invoice.pdf",
    metadata: {},
    raw_text: null,
    confidence_scores: {
      vendor_name: 0.92,
      invoice_number: 0.88,
      invoice_date: 0.75,
      total_amount: 0.84,
    },
    error_message: null,
    uploaded_by: null,
    approved_by: null,
    uploaded_at: "2026-01-15T10:00:00Z",
    processed_at: null,
    approved_at: null,
    exported_at: null,
    rejection_note: null,
    progress: 100,
    duplicate_status: "none",
    duplicate_of: null,
    duplicate_group_id: null,
    created_at: "2026-01-15T10:00:00Z",
    updated_at: "2026-01-15T10:00:00Z",
    line_items: [
      {
        id: "li-1",
        invoice_id: "inv-1",
        sort_order: 1,
        quantity: 2,
        size: null,
        unit: null,
        description: "Chicken",
        item_code: null,
        unit_price: 10,
        extended_price: 20,
        category: "Poultry",
        account: 5000,
        sub_account: null,
        extra: {},
        created_at: "2026-01-15T10:00:00Z",
        updated_at: "2026-01-15T10:00:00Z",
      },
    ],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Invoice review save workflow", () => {
  it("shows dirty state for metadata edits and saves with line_items payload", async () => {
    mockedUpdateInvoice.mockResolvedValue({
      ...makeInvoice(),
      vendor_name: "US Foods",
    });

    render(<InvoiceReviewClient invoice={makeInvoice()} pdfUrl="/api/invoices/inv-1/pdf" />);

    const vendorInput = screen.getByLabelText("Vendor Name");
    fireEvent.change(vendorInput, { target: { value: "US Foods" } });

    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("save-review-button"));

    await waitFor(() => {
      expect(mockedUpdateInvoice).toHaveBeenCalledTimes(1);
    });

    expect(mockedUpdateInvoice).toHaveBeenCalledWith(
      "inv-1",
      expect.objectContaining({
        vendor_name: "US Foods",
        line_items: [
          expect.objectContaining({
            description: "Chicken",
            unit_price: 10,
            extended_price: 20,
          }),
        ],
      })
    );

    await waitFor(() => {
      expect(screen.getByText("All changes saved")).toBeInTheDocument();
    });
  });

  it("tracks line item edits as unsaved and persists edited row values", async () => {
    mockedUpdateInvoice.mockResolvedValue(makeInvoice());

    render(<InvoiceReviewClient invoice={makeInvoice()} pdfUrl="/api/invoices/inv-1/pdf" />);

    fireEvent.click(screen.getByText("Chicken"));
    const activeInput = screen.getByDisplayValue("Chicken");
    fireEvent.change(activeInput, { target: { value: "Chicken Breast" } });
    fireEvent.blur(activeInput);

    expect(screen.getByText(/unsaved row/i)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("save-review-button"));

    await waitFor(() => {
      expect(mockedUpdateInvoice).toHaveBeenCalledWith(
        "inv-1",
        expect.objectContaining({
          line_items: [
            expect.objectContaining({ description: "Chicken Breast" }),
          ],
        })
      );
    });
  });

  it("shows inline error state when save fails", async () => {
    mockedUpdateInvoice.mockRejectedValue(new Error("Save failed"));

    render(<InvoiceReviewClient invoice={makeInvoice()} pdfUrl="/api/invoices/inv-1/pdf" />);

    fireEvent.change(screen.getByLabelText("Invoice Number"), {
      target: { value: "INV-999" },
    });

    fireEvent.click(screen.getByTestId("save-review-button"));

    await waitFor(() => {
      expect(screen.getByText("Save failed")).toBeInTheDocument();
    });
  });
});
