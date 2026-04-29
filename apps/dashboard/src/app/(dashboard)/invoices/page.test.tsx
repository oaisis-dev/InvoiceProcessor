import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Invoice, InvoiceStatus } from "@/types/database";

vi.mock("@/lib/queries/invoices", () => ({
  getInvoices: vi.fn(),
  getReviewRecommendations: vi.fn(),
  getOrgConfigVersion: vi.fn().mockResolvedValue(1),
}));

vi.mock("next/navigation", () => ({
  useRouter: vi.fn().mockReturnValue({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: vi.fn().mockReturnValue(new URLSearchParams()),
  usePathname: vi.fn().mockReturnValue("/invoices"),
}));

vi.mock("@/components/upload/upload-modal-context", () => ({
  useUploadModal: vi.fn().mockReturnValue({ open: vi.fn() }),
}));

// InvoicesPageClient calls useInvoiceListRealtime → useSupabase →
// createClient(SUPABASE_URL). The test runner has no Supabase env, so stub
// the realtime hook to a no-op.
vi.mock("@/hooks/use-invoice-list-realtime", () => ({
  useInvoiceListRealtime: vi.fn(),
}));

import { getInvoices, getReviewRecommendations } from "@/lib/queries/invoices";
import InvoicesPage from "./page";
import { InvoicesPageClient } from "./invoices-page-client";

const mockedGetInvoices = vi.mocked(getInvoices);
const mockedGetReviewRecommendations = vi.mocked(getReviewRecommendations);

function makeInvoice(id: string, status: InvoiceStatus): Invoice {
  return {
    id,
    org_id: "org-1",
    location_id: null,
    status,
    processing_stage: null,
    source: "web_upload",
    vendor_name: `Vendor ${id}`,
    invoice_number: `INV-${id}`,
    invoice_date: "2026-01-12",
    total_amount: 120,
    original_filename: `invoice-${id}.pdf`,
    stored_path: `invoices/${id}.pdf`,
    metadata: {},
    raw_text: null,
    confidence_scores: null,
    error_message: null,
    uploaded_by: null,
    approved_by: null,
    uploaded_at: "2026-01-12T10:00:00Z",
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
    raw_extraction: null,
    normalized_document: null,
    normalization_status: "pending",
    normalized_with_config_version: null,
    detected_settings: null,
    needs_reexport: false,
    created_at: "2026-01-12T10:00:00Z",
    updated_at: "2026-01-12T10:00:00Z",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedGetReviewRecommendations.mockResolvedValue({
    duplicates: [],
    mismatches: [],
  });
});

describe("InvoicesPage", () => {
  it("passes status/vendor/date/search filter params to getInvoices", async () => {
    mockedGetInvoices.mockResolvedValue({ data: [], count: 0 });

    const Component = await InvoicesPage({
      searchParams: Promise.resolve({
        status: "processing",
        source: "email",
        search: "shrimp",
        dateFrom: "2026-01-01",
        dateTo: "2026-01-31",
        duplicateStatus: "suspected",
        page: "2",
        limit: "10",
      }),
    });

    render(Component);

    expect(mockedGetInvoices).toHaveBeenCalledWith({
      status: "processing",
      statuses: undefined,
      source: "email",
      search: "shrimp",
      duplicateStatus: "suspected",
      page: 2,
      perPage: 10,
    });
  });

  it("renders status badges for all 8 canonical statuses", () => {
    const statuses: InvoiceStatus[] = [
      "uploaded",
      "queued",
      "processing",
      "ready_for_review",
      "failed",
      "cancelled",
      "approved",
      "exported",
    ];

    const invoices = statuses.map((status, index) =>
      makeInvoice(String(index + 1), status)
    );

    render(
      <InvoicesPageClient
        invoices={invoices}
        totalCount={invoices.length}
        currentPage={1}
        totalPages={1}
        perPage={50}
        orgConfigVersion={1}
      />
    );

    for (const label of [
      "Uploaded",
      "Queued",
      "Processing",
      "Ready for review",
      "Failed",
      "Cancelled",
      "Approved",
      "Downloaded",
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it("renders invoice number text in the table", () => {
    render(
      <InvoicesPageClient
        invoices={[makeInvoice("abc123", "ready_for_review")]}
        totalCount={1}
        currentPage={1}
        totalPages={1}
        perPage={50}
        orgConfigVersion={1}
      />
    );

    expect(screen.getByText("INV-abc123")).toBeInTheDocument();
  });
});
