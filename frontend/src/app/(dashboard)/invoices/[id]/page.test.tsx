import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(),
}));

vi.mock("@/lib/api-client", () => ({
  updateInvoice: vi.fn(),
}));

import { useRouter } from "next/navigation";
import { updateInvoice } from "@/lib/api-client";
import { InvoiceReviewClient } from "./review-client";
import type { InvoiceWithLineItems } from "@/types/database";

const mockPush = vi.fn();
const mockRefresh = vi.fn();

const baseInvoice: InvoiceWithLineItems = {
  id: "inv-1",
  org_id: "org-1",
  location_id: null,
  status: "ready_for_review",
  processing_stage: null,
  source: "web_upload",
  vendor_name: "Sysco",
  invoice_number: "INV-100",
  invoice_date: "2026-02-15",
  total_amount: 125,
  original_filename: "invoice.pdf",
  stored_path: "invoices/inv-1/invoice.pdf",
  metadata: {},
  raw_text: null,
  confidence_scores: { vendor_name: 0.95 },
  error_message: null,
  uploaded_by: "user-1",
  approved_by: null,
  uploaded_at: "2026-02-15T00:00:00.000Z",
  processed_at: null,
  approved_at: null,
  exported_at: null,
  rejection_note: null,
  progress: 100,
  duplicate_status: "none",
  duplicate_of: null,
  duplicate_group_id: null,
  has_total_mismatch: false,
  is_non_invoice: false,
  created_at: "2026-02-15T00:00:00.000Z",
  updated_at: "2026-02-15T00:00:00.000Z",
  line_items: [
    {
      id: "li-1",
      invoice_id: "inv-1",
      sort_order: 1,
      quantity: 1,
      size: null,
      unit: null,
      description: "Chicken Breast",
      item_code: null,
      unit_price: 125,
      extended_price: 125,
      tax_amount: null,
      category: "protein",
      account: 5000,
      sub_account: null,
      extra: {},
      created_at: "2026-02-15T00:00:00.000Z",
      updated_at: "2026-02-15T00:00:00.000Z",
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useRouter).mockReturnValue({
    push: mockPush,
    refresh: mockRefresh,
  } as never);
});

describe("Invoice review save flow", () => {
  it("persists metadata and line_items together and shows save lifecycle", async () => {
    vi.mocked(updateInvoice).mockResolvedValue({
      ...baseInvoice,
      vendor_name: "Sysco Foods",
      updated_at: "2026-02-16T00:00:00.000Z",
    });

    render(
      <InvoiceReviewClient
        invoice={baseInvoice}
        documentUrl={null}
        documentKind="unknown"
      />
    );

    const vendorInput = screen.getByLabelText(/Vendor Name/i);
    fireEvent.change(vendorInput, { target: { value: "Sysco Foods" } });

    fireEvent.click(screen.getByText("Chicken Breast"));
    const lineItemInput = screen.getByDisplayValue("Chicken Breast");
    fireEvent.change(lineItemInput, { target: { value: "Chicken Thigh" } });
    fireEvent.keyDown(lineItemInput, { key: "Enter" });

    expect(screen.getByText(/Unsaved changes/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Save Changes/i }));

    await waitFor(() => {
      expect(updateInvoice).toHaveBeenCalledWith(
        "inv-1",
        expect.objectContaining({
          vendor_name: "Sysco Foods",
          line_items: expect.arrayContaining([
            expect.objectContaining({ description: "Chicken Thigh" }),
          ]),
        })
      );
    });

    expect(screen.getByText(/All changes saved/i)).toBeInTheDocument();
  });

  it("shows save error state when persistence fails", async () => {
    vi.mocked(updateInvoice).mockRejectedValue(new Error("save failed"));

    render(
      <InvoiceReviewClient
        invoice={baseInvoice}
        documentUrl={null}
        documentKind="unknown"
      />
    );

    fireEvent.change(screen.getByLabelText(/Vendor Name/i), {
      target: { value: "Updated Vendor" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Save Changes/i }));

    await waitFor(() => {
      expect(updateInvoice).toHaveBeenCalledTimes(1);
    });

    await waitFor(() => {
      expect(screen.getByText(/Save failed/i)).toBeInTheDocument();
    });
  });

  it("renders extraction warnings and low-confidence row marker", async () => {
    render(
      <InvoiceReviewClient
        invoice={{
          ...baseInvoice,
          confidence_scores: { vendor_name: 0.95, total_amount: 0.74 },
          metadata: {
            recommendations: [
              {
                type: "low_confidence_value",
                field: "total",
                confidence: 0.74,
                message: "total may be inaccurate",
              },
              {
                type: "low_confidence_value",
                field: "unit_price",
                sort_order: 1,
                confidence: 0.65,
                message: "Line item #1 unit_price may be inaccurate",
              },
            ],
          },
        }}
        pdfUrl={null}
      />
    );

    expect(screen.getByText(/Extraction warnings/i)).toBeInTheDocument();
    expect(screen.getByText(/total may be inaccurate/i)).toBeInTheDocument();
    expect(
      screen.getByLabelText(/Low-confidence values on row 1: unit_price/i)
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Medium confidence: 74%/i)).toBeInTheDocument();
  });
});
