import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api-client", () => ({
  uploadInvoices: vi.fn(),
  getInvoiceStatus: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
  },
}));

import { getInvoiceStatus, uploadInvoices } from "@/lib/api-client";
import { UploadSection } from "./upload-section";

const mockedUploadInvoices = vi.mocked(uploadInvoices);
const mockedGetInvoiceStatus = vi.mocked(getInvoiceStatus);

function selectFiles(container: HTMLElement, files: File[]) {
  const input = container.querySelector("input[type='file']") as HTMLInputElement;
  fireEvent.change(input, { target: { files } });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("UploadSection", () => {
  it("renders upload heading and drop zone", () => {
    render(<UploadSection />);

    expect(screen.getByText("Upload Invoices")).toBeInTheDocument();
    expect(screen.getByText("Drop your PDF files here")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /browse files/i })).toBeInTheDocument();
  });

  it("handles mixed batch outcomes and keeps per-file results visible", async () => {
    const fileA = new File(["a"], "good.pdf", { type: "application/pdf" });
    const fileB = new File(["b"], "bad.pdf", { type: "application/pdf" });

    mockedUploadInvoices.mockResolvedValue({
      uploaded: 1,
      invoiceIds: ["inv-1"],
      results: [
        {
          id: "inv-1",
          filename: "good.pdf",
          status: "queued",
          reason: null,
        },
        {
          id: null,
          filename: "bad.pdf",
          status: "failed",
          reason: "Vendor template rejected",
        },
      ],
    });

    mockedGetInvoiceStatus.mockResolvedValue({
      id: "inv-1",
      status: "ready_for_review",
      processing_stage: null,
      progress: 100,
      error_message: null,
    });

    const { container } = render(<UploadSection />);
    selectFiles(container, [fileA, fileB]);

    fireEvent.click(screen.getByRole("button", { name: /upload 2 files/i }));

    await waitFor(() => {
      expect(mockedUploadInvoices).toHaveBeenCalledTimes(1);
    });

    expect(screen.getByText("good.pdf")).toBeInTheDocument();
    expect(screen.getByText("bad.pdf")).toBeInTheDocument();
    expect(screen.getByText("Vendor template rejected")).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByRole("link", { name: /review invoice/i })).toBeInTheDocument();
    }, { timeout: 7_000 });
  });

  it(
    "polls invoice status and updates from processing to review-ready",
    async () => {
    const file = new File(["a"], "invoice.pdf", { type: "application/pdf" });

    mockedUploadInvoices.mockResolvedValue({
      uploaded: 1,
      invoiceIds: ["inv-42"],
      results: [
        {
          id: "inv-42",
          filename: "invoice.pdf",
          status: "queued",
          reason: null,
        },
      ],
    });

    mockedGetInvoiceStatus
      .mockResolvedValueOnce({
        id: "inv-42",
        status: "processing",
        processing_stage: "ocr",
        progress: 40,
        error_message: null,
      })
      .mockResolvedValue({
        id: "inv-42",
        status: "ready_for_review",
        processing_stage: null,
        progress: 100,
        error_message: null,
      });

    const { container } = render(<UploadSection />);
    selectFiles(container, [file]);

    fireEvent.click(screen.getByRole("button", { name: /upload 1 file/i }));

    await waitFor(() => {
      expect(mockedUploadInvoices).toHaveBeenCalledTimes(1);
    });

    await waitFor(() => {
      expect(screen.getByText("Processing")).toBeInTheDocument();
    });

    await waitFor(() => {
      expect(screen.getByText("Ready for Review")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /review invoice/i })).toBeInTheDocument();
    }, { timeout: 7_000 });
    },
    15_000
  );

  it("shows inline per-file error when upload request fails", async () => {
    const file = new File(["a"], "invoice.pdf", { type: "application/pdf" });
    mockedUploadInvoices.mockRejectedValue(new Error("Backend unavailable"));

    const { container } = render(<UploadSection />);
    selectFiles(container, [file]);

    fireEvent.click(screen.getByRole("button", { name: /upload 1 file/i }));

    await waitFor(() => {
      expect(screen.getByText("Backend unavailable")).toBeInTheDocument();
    });
  });
});
