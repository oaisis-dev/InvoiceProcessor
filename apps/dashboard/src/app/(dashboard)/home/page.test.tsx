import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { DashboardStats, Invoice } from "@/types/database";

// ---------------------------------------------------------------------------
// Mock the Supabase query layer used by the server component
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
    created_at: "2024-12-14T10:00:00Z",
    updated_at: "2024-12-14T10:00:00Z",
  },
];

vi.mock("@/lib/queries/invoices", () => ({
  getDashboardStats: vi.fn(),
  getPriorityInvoices: vi.fn(),
}));

vi.mock("@/lib/queries/analytics", () => ({
  getSpendByPeriod: vi.fn().mockResolvedValue([]),
  getSpendByVendor: vi.fn().mockResolvedValue([]),
  getProcessingMetrics: vi.fn().mockResolvedValue([]),
}));

vi.mock("@clerk/nextjs/server", () => ({
  currentUser: vi.fn().mockResolvedValue({
    firstName: "Peter",
    fullName: "Peter Maltby",
  }),
}));

import {
  getDashboardStats,
  getPriorityInvoices,
} from "@/lib/queries/invoices";
import DashboardPage from "./page";

const mockedGetStats = vi.mocked(getDashboardStats);
const mockedGetRecentInvoices = vi.mocked(getPriorityInvoices);

function setupMocks() {
  mockedGetStats.mockResolvedValue(mockStats);
  mockedGetRecentInvoices.mockResolvedValue(mockInvoices);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("DashboardPage", () => {
  describe("stat cards", () => {
    it("renders stat cards with correct labels", async () => {
      setupMocks();
      const Component = await DashboardPage({
        searchParams: Promise.resolve({}),
      });
      render(Component);

      expect(screen.getByText("Total Invoices")).toBeInTheDocument();
      expect(screen.getAllByText("Ready for Review").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("Processing").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("Approved").length).toBeGreaterThanOrEqual(1);
    });

    it("displays stat values", async () => {
      setupMocks();
      const Component = await DashboardPage({
        searchParams: Promise.resolve({}),
      });
      render(Component);

      expect(screen.getByText("127")).toBeInTheDocument(); // total
      // Values may appear in multiple places (stat cards, greeting card, right rail)
      expect(screen.getAllByText("8").length).toBeGreaterThanOrEqual(1); // pending
      expect(screen.getAllByText("5").length).toBeGreaterThanOrEqual(1); // queued
      expect(screen.getAllByText("12").length).toBeGreaterThanOrEqual(1); // approved
    });

    it("displays subtitles for stat cards", async () => {
      setupMocks();
      const Component = await DashboardPage({
        searchParams: Promise.resolve({}),
      });
      render(Component);

      expect(screen.getByText("All time")).toBeInTheDocument();
      expect(screen.getByText("Awaiting review")).toBeInTheDocument();
      expect(screen.getByText("In the pipeline")).toBeInTheDocument();
      expect(screen.getByText("9 exported")).toBeInTheDocument();
    });

    it("uses GlassCard components for stat cards", async () => {
      setupMocks();
      const Component = await DashboardPage({
        searchParams: Promise.resolve({}),
      });
      const { container } = render(Component);

      const glassCards = container.querySelectorAll(
        "[data-slot='glass-card']"
      );
      expect(glassCards.length).toBeGreaterThanOrEqual(4);
    });
  });

  describe("recent invoices table", () => {
    it("renders table header with correct columns", async () => {
      setupMocks();
      const Component = await DashboardPage({
        searchParams: Promise.resolve({}),
      });
      render(Component);

      // "Name" may appear in multiple places (table header + right rail headers)
      expect(screen.getAllByText("Name").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("Date").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("Amount").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("Status").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("Source").length).toBeGreaterThanOrEqual(1);
    });

    it("renders section heading and subtitle", async () => {
      setupMocks();
      const Component = await DashboardPage({
        searchParams: Promise.resolve({}),
      });
      render(Component);

      expect(screen.getByText("List of Invoices to Review")).toBeInTheDocument();
      expect(
        screen.getByText("Latest invoice processing activity")
      ).toBeInTheDocument();
    });

    it("renders invoice rows from query response", async () => {
      setupMocks();
      const Component = await DashboardPage({
        searchParams: Promise.resolve({}),
      });
      render(Component);

      // Invoice numbers may appear in table + right rail + activity feed
      expect(screen.getAllByText("INV-001").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("INV-002").length).toBeGreaterThanOrEqual(1);
    });

    it("renders status badges", async () => {
      setupMocks();
      const Component = await DashboardPage({
        searchParams: Promise.resolve({}),
      });
      const { container } = render(Component);

      const statusBadges = container.querySelectorAll(
        "[data-slot='status-badge']"
      );
      // 2 in table + potentially more in right rail processed section
      expect(statusBadges.length).toBeGreaterThanOrEqual(2);
    });

    it("formats amounts with dollar sign and commas", async () => {
      setupMocks();
      const Component = await DashboardPage({
        searchParams: Promise.resolve({}),
      });
      render(Component);

      // Amounts appear in table + right rail task list
      expect(screen.getAllByText("$2,450.00").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("$1,890.50").length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("query integration", () => {
    it("calls getDashboardStats", async () => {
      setupMocks();
      await DashboardPage({ searchParams: Promise.resolve({}) });

      expect(mockedGetStats).toHaveBeenCalledOnce();
    });

    it("calls getPriorityInvoices for recent invoices", async () => {
      setupMocks();
      await DashboardPage({ searchParams: Promise.resolve({}) });

      expect(mockedGetRecentInvoices).toHaveBeenCalledWith(10);
    });
  });

  describe("empty state", () => {
    it("renders empty state when no invoices", async () => {
      mockedGetStats.mockResolvedValue(mockStats);
      mockedGetRecentInvoices.mockResolvedValue([]);
      const Component = await DashboardPage({
        searchParams: Promise.resolve({}),
      });
      render(Component);

      expect(screen.getByText("No invoices yet")).toBeInTheDocument();
    });
  });

  describe("greeting card", () => {
    it("renders greeting with user name", async () => {
      setupMocks();
      const Component = await DashboardPage({
        searchParams: Promise.resolve({}),
      });
      render(Component);

      expect(screen.getByText("Hello Peter")).toBeInTheDocument();
    });
  });
});
