import { render, screen, waitFor, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { DashboardStats, Invoice } from "@/types/database";

// ---------------------------------------------------------------------------
// Mock all data-fetching layers used by the page's async server components
// ---------------------------------------------------------------------------

const mockStats: DashboardStats = {
  total: 127,
  pending: 8,
  approved: 12,
  failed: 3,
  queued: 5,
  exported: 9,
  processed_today: 23,
  suspected_duplicates: 0,
  email_invoices: 2,
};

const mockInvoices: Invoice[] = [
  {
    id: "1",
    org_id: "org-1",
    location_id: null,
    status: "approved",
    processing_stage: null,
    source: "web_upload",
    vendor_name: "US Foods",
    invoice_number: "INV-001",
    invoice_date: "2024-12-15",
    total_amount: 2450.0,
    original_filename: "inv001.pdf",
    stored_path: "/invoices/inv001.pdf",
    metadata: {},
    raw_text: null,
    confidence_scores: null,
    error_message: null,
    uploaded_by: null,
    approved_by: null,
    uploaded_at: "2024-12-15T10:00:00Z",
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
    normalization_status: "pending" as const,
    normalized_with_config_version: null,
    detected_settings: null,
    needs_reexport: false,
    created_at: "2024-12-15T10:00:00Z",
    updated_at: "2024-12-15T10:00:00Z",
  },
  {
    id: "2",
    org_id: "org-1",
    location_id: null,
    status: "ready_for_review",
    processing_stage: null,
    source: "email",
    vendor_name: "Sysco Corp",
    invoice_number: "INV-002",
    invoice_date: "2024-12-14",
    total_amount: 1890.5,
    original_filename: "inv002.pdf",
    stored_path: "/invoices/inv002.pdf",
    metadata: {},
    raw_text: null,
    confidence_scores: null,
    error_message: null,
    uploaded_by: null,
    approved_by: null,
    uploaded_at: "2024-12-14T10:00:00Z",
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
    normalization_status: "pending" as const,
    normalized_with_config_version: null,
    detected_settings: null,
    needs_reexport: false,
    created_at: "2024-12-14T10:00:00Z",
    updated_at: "2024-12-14T10:00:00Z",
  },
];

// --- Query layer mocks ---
vi.mock("@/lib/queries/invoices", () => ({
  getDashboardStats: vi.fn(),
  getPriorityInvoices: vi.fn(),
  getRecentInvoices: vi.fn(),
}));

vi.mock("@/lib/queries/home-data", () => ({
  getEmailAccountSummary: vi.fn().mockResolvedValue([]),
  getLastEmailSync: vi.fn().mockResolvedValue(null),
  getTemplateCoverage: vi.fn().mockResolvedValue({
    filename: null,
    fieldsMapped: 0,
    fieldsUnmapped: 0,
    coveragePercent: 0,
  }),
  getInvoiceValueThisMonth: vi.fn().mockResolvedValue({
    totalValue: 0,
    totalCount: 0,
    approved: { value: 0, count: 0 },
    pending: { value: 0, count: 0 },
    processing: { value: 0, count: 0 },
  }),
}));

// --- Supabase mocks (used by inline getRecentNotifications & getUserFirstName) ---
const mockSupabaseChain = {
  from: vi.fn(() => mockSupabaseChain),
  select: vi.fn(() => mockSupabaseChain),
  eq: vi.fn(() => mockSupabaseChain),
  is: vi.fn(() => mockSupabaseChain),
  or: vi.fn(() => mockSupabaseChain),
  order: vi.fn(() => mockSupabaseChain),
  limit: vi.fn(() => Promise.resolve({ data: [], error: null })),
  maybeSingle: vi.fn(() =>
    Promise.resolve({ data: { display_name: "Peter Maltby" }, error: null })
  ),
};

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: vi.fn(() => Promise.resolve(mockSupabaseChain)),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(() => mockSupabaseChain),
}));

// --- Clerk server auth mock ---
vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn().mockResolvedValue({ userId: "test_user_id" }),
  currentUser: vi.fn().mockResolvedValue({
    firstName: "Peter",
    fullName: "Peter Maltby",
  }),
}));

// --- Mock client-side components that need hooks/context ---
vi.mock("@/components/dashboard/notification-ticker", () => ({
  NotificationTicker: () => <div data-testid="notification-ticker" />,
}));

vi.mock("@/components/dashboard/ask-anything-input", () => ({
  AskAnythingInput: () => <div data-testid="ask-anything" />,
}));

// --- Mock SectionReveal to avoid motion dependency issues ---
vi.mock("@/components/ui/section-reveal", () => ({
  SectionReveal: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

// --- Stub the upload-modal context so IngestionCards' UploadInvoiceCTA renders
//     without a real UploadModalProvider in the test tree. ---
vi.mock("@/components/upload/upload-modal-context", () => ({
  useUploadModal: () => ({ isOpen: false, open: vi.fn(), close: vi.fn() }),
}));

import React from "react";
import {
  getDashboardStats,
  getPriorityInvoices,
  getRecentInvoices,
} from "@/lib/queries/invoices";
import { createAdminClient } from "@/lib/supabase/admin";
import DashboardPage from "./page";

const mockedGetStats = vi.mocked(getDashboardStats);
const mockedGetPriorityInvoices = vi.mocked(getPriorityInvoices);
const mockedGetRecentInvoices = vi.mocked(getRecentInvoices);
const mockedCreateAdminClient = vi.mocked(createAdminClient);

function setupMocks() {
  mockedGetStats.mockResolvedValue(mockStats);
  mockedGetPriorityInvoices.mockResolvedValue(mockInvoices);
  mockedGetRecentInvoices.mockResolvedValue(mockInvoices);
}

/**
 * Helper: render the page and flush all microtasks so Suspense children
 * (async server components) resolve and their output appears in the DOM.
 */
async function renderPage() {
  let result!: ReturnType<typeof render>;
  await act(async () => {
    result = render(<DashboardPage />);
  });
  return result;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("DashboardPage", () => {
  describe("page shell", () => {
    it("renders the outer layout container", async () => {
      setupMocks();
      await renderPage();
      expect(document.querySelector(".flex.min-w-0")).toBeInTheDocument();
    });

    it("renders Suspense children as they resolve", async () => {
      setupMocks();
      await renderPage();
      // DashboardContent is async — wait for it to resolve past the skeleton
      const greeting = await screen.findByText(/Peter/, {}, { timeout: 3000 });
      expect(greeting).toBeInTheDocument();
    });
  });

  describe("week-at-a-glance stats", () => {
    it("renders stat labels", async () => {
      setupMocks();
      await renderPage();
      expect(screen.getByText("Processed today")).toBeInTheDocument();
      // "Approved" may also appear as a status badge in the attention section
      expect(
        screen.getAllByText("Approved").length
      ).toBeGreaterThanOrEqual(1);
      expect(
        screen.getAllByText("Failed").length
      ).toBeGreaterThanOrEqual(1);
      expect(screen.getByText("Pending review")).toBeInTheDocument();
    });

    it("displays stat values from dashboard stats", async () => {
      setupMocks();
      await renderPage();
      // processed_today=23, approved=12, failed=3, pending=8
      // Values may appear in multiple sections (stats + attention items)
      expect(
        screen.getAllByText("23").length
      ).toBeGreaterThanOrEqual(1);
      expect(
        screen.getAllByText("12").length
      ).toBeGreaterThanOrEqual(1);
      expect(
        screen.getAllByText("3").length
      ).toBeGreaterThanOrEqual(1);
      expect(
        screen.getAllByText("8").length
      ).toBeGreaterThanOrEqual(1);
    });
  });

  describe("recently processed table", () => {
    it("renders table header with correct columns", async () => {
      setupMocks();
      await renderPage();
      expect(
        screen.getAllByText("Vendor").length
      ).toBeGreaterThanOrEqual(1);
      expect(
        screen.getAllByText("Invoice #").length
      ).toBeGreaterThanOrEqual(1);
      expect(
        screen.getAllByText("Status").length
      ).toBeGreaterThanOrEqual(1);
      expect(
        screen.getAllByText("Amount").length
      ).toBeGreaterThanOrEqual(1);
      expect(
        screen.getAllByText("Source").length
      ).toBeGreaterThanOrEqual(1);
    });

    it("renders section heading", async () => {
      setupMocks();
      await renderPage();
      expect(screen.getByText("Recently uploaded")).toBeInTheDocument();
    });

    it("renders invoice rows from query response", async () => {
      setupMocks();
      await renderPage();
      expect(
        screen.getAllByText("US Foods").length
      ).toBeGreaterThanOrEqual(1);
      expect(
        screen.getAllByText("Sysco Corp").length
      ).toBeGreaterThanOrEqual(1);
    });

    it("renders status badges", async () => {
      setupMocks();
      const { container } = await renderPage();
      const statusBadges = container.querySelectorAll(
        "[data-slot='status-badge']"
      );
      expect(statusBadges.length).toBeGreaterThanOrEqual(2);
    });

    it("formats amounts with dollar sign and commas", async () => {
      setupMocks();
      await renderPage();
      expect(
        screen.getAllByText("$2,450.00").length
      ).toBeGreaterThanOrEqual(1);
      expect(
        screen.getAllByText("$1,890.50").length
      ).toBeGreaterThanOrEqual(1);
    });
  });

  describe("query integration", () => {
    it("calls getDashboardStats", async () => {
      setupMocks();
      await renderPage();
      expect(mockedGetStats).toHaveBeenCalled();
    });

    it("calls getPriorityInvoices for attention section", async () => {
      setupMocks();
      await renderPage();
      expect(mockedGetPriorityInvoices).toHaveBeenCalledWith(10);
    });
  });

  describe("empty state", () => {
    it("renders empty table message when no invoices", async () => {
      mockedGetStats.mockResolvedValue(mockStats);
      mockedGetPriorityInvoices.mockResolvedValue([]);
      mockedGetRecentInvoices.mockResolvedValue([]);
      await renderPage();
      expect(
        screen.getByText("No invoices uploaded yet.")
      ).toBeInTheDocument();
    });
  });

  describe("greeting section", () => {
    it("renders greeting with user name from database", async () => {
      setupMocks();
      await renderPage();
      // HomeGreeting renders "Hello, Peter" (or time-of-day greeting + name)
      expect(screen.getByText(/Peter/)).toBeInTheDocument();
    });

    it("fetches user name from supabase admin client", async () => {
      setupMocks();
      await renderPage();
      expect(mockedCreateAdminClient).toHaveBeenCalled();
    });
  });
});
