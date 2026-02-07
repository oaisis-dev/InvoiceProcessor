import { render, screen, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import DashboardPage from "./page";
import type { DashboardStats, RecentInvoice } from "./types";

const mockStats: DashboardStats = {
  total_invoices: 127,
  total_invoices_change: 12,
  processed_today: 23,
  pending_review: 8,
  total_amount: 47329,
  total_amount_change: 18,
  avg_processing_time: 2.3,
  avg_processing_time_change: -15,
};

const mockInvoices: RecentInvoice[] = [
  {
    id: "1",
    invoice_id: "INV-001",
    vendor: "US Foods",
    date: "2024-12-15",
    amount: 2450.0,
    confidence: "high",
    status: "Verified",
  },
  {
    id: "2",
    invoice_id: "INV-002",
    vendor: "Sysco Corp",
    date: "2024-12-14",
    amount: 1890.5,
    confidence: "medium",
    status: "Needs Review",
  },
  {
    id: "3",
    invoice_id: "INV-003",
    vendor: "Performance Food",
    date: "2024-12-13",
    amount: 3200.0,
    confidence: "low",
    status: "Needs Review",
  },
  {
    id: "4",
    invoice_id: "INV-004",
    vendor: "Gordon Food Svc",
    date: "2024-12-12",
    amount: 1560.75,
    confidence: "high",
    status: "Exported",
  },
  {
    id: "5",
    invoice_id: "INV-005",
    vendor: "Ben E. Keith",
    date: "2024-12-11",
    amount: 980.25,
    confidence: "high",
    status: "Verified",
  },
];

vi.mock("@/lib/api", () => ({
  apiFetch: vi.fn(),
}));

import { apiFetch } from "@/lib/api";

const mockedApiFetch = vi.mocked(apiFetch);

function setupApiMocks() {
  mockedApiFetch.mockImplementation((path: string) => {
    if (path === "/api/v1/dashboard/stats") {
      return Promise.resolve(mockStats);
    }
    if (path.startsWith("/api/v1/invoices")) {
      return Promise.resolve(mockInvoices);
    }
    return Promise.reject(new Error(`Unexpected path: ${path}`));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("DashboardPage", () => {
  describe("stat cards", () => {
    it("renders four stat cards with correct labels", async () => {
      setupApiMocks();
      render(<DashboardPage />);

      await waitFor(() => {
        expect(screen.getByText("Total Invoices")).toBeInTheDocument();
        expect(screen.getByText("Processed Today")).toBeInTheDocument();
        expect(screen.getByText("Total Amount")).toBeInTheDocument();
        expect(screen.getByText("Avg. Processing Time")).toBeInTheDocument();
      });
    });

    it("displays stat values from API response", async () => {
      setupApiMocks();
      render(<DashboardPage />);

      await waitFor(() => {
        expect(screen.getByText("127")).toBeInTheDocument();
        expect(screen.getByText("23")).toBeInTheDocument();
        expect(screen.getByText("$47,329")).toBeInTheDocument();
        expect(screen.getByText("2.3 min")).toBeInTheDocument();
      });
    });

    it("displays trend indicators with change percentages", async () => {
      setupApiMocks();
      render(<DashboardPage />);

      await waitFor(() => {
        expect(screen.getByText("+12% from last month")).toBeInTheDocument();
        expect(screen.getByText("8 pending review")).toBeInTheDocument();
        expect(screen.getByText("+18% from last month")).toBeInTheDocument();
        expect(screen.getByText("-15% improvement")).toBeInTheDocument();
      });
    });

    it("uses GlassCard components for stat cards", async () => {
      setupApiMocks();
      const { container } = render(<DashboardPage />);

      await waitFor(() => {
        const glassCards = container.querySelectorAll(
          "[data-slot='glass-card']"
        );
        // 4 stat cards + 1 recent invoices card = 5
        expect(glassCards.length).toBeGreaterThanOrEqual(5);
      });
    });
  });

  describe("skeleton loading states", () => {
    it("shows skeleton elements while data is loading", () => {
      mockedApiFetch.mockImplementation(() => new Promise(() => {}));
      const { container } = render(<DashboardPage />);

      const skeletons = container.querySelectorAll("[data-slot='skeleton']");
      expect(skeletons.length).toBeGreaterThan(0);
    });
  });

  describe("recent invoices table", () => {
    it("renders table header with correct columns", async () => {
      setupApiMocks();
      render(<DashboardPage />);

      await waitFor(() => {
        expect(screen.getByText("Invoice ID")).toBeInTheDocument();
        expect(screen.getByText("Vendor")).toBeInTheDocument();
        expect(screen.getByText("Date")).toBeInTheDocument();
        expect(screen.getByText("Amount")).toBeInTheDocument();
        expect(screen.getByText("Confidence")).toBeInTheDocument();
        expect(screen.getByText("Status")).toBeInTheDocument();
      });
    });

    it("renders section heading and subtitle", async () => {
      setupApiMocks();
      render(<DashboardPage />);

      await waitFor(() => {
        expect(screen.getByText("Recent Invoices")).toBeInTheDocument();
        expect(
          screen.getByText("Latest invoice processing activity")
        ).toBeInTheDocument();
      });
    });

    it("renders invoice rows from API response", async () => {
      setupApiMocks();
      render(<DashboardPage />);

      await waitFor(() => {
        expect(screen.getByText("INV-001")).toBeInTheDocument();
        expect(screen.getByText("US Foods")).toBeInTheDocument();
        expect(screen.getByText("INV-002")).toBeInTheDocument();
        expect(screen.getByText("Sysco Corp")).toBeInTheDocument();
      });
    });

    it("renders confidence badges with correct levels", async () => {
      setupApiMocks();
      const { container } = render(<DashboardPage />);

      await waitFor(() => {
        const confidenceBadges = container.querySelectorAll(
          "[data-slot='confidence-badge']"
        );
        expect(confidenceBadges.length).toBe(5);
      });
    });

    it("renders status badges", async () => {
      setupApiMocks();
      const { container } = render(<DashboardPage />);

      await waitFor(() => {
        const statusBadges = container.querySelectorAll(
          "[data-slot='status-badge']"
        );
        expect(statusBadges.length).toBe(5);
      });
    });

    it("formats amounts with dollar sign and commas", async () => {
      setupApiMocks();
      render(<DashboardPage />);

      await waitFor(() => {
        expect(screen.getByText("$2,450.00")).toBeInTheDocument();
        expect(screen.getByText("$1,890.50")).toBeInTheDocument();
      });
    });
  });

  describe("API integration", () => {
    it("calls apiFetch for dashboard stats", async () => {
      setupApiMocks();
      render(<DashboardPage />);

      await waitFor(() => {
        expect(mockedApiFetch).toHaveBeenCalledWith("/api/v1/dashboard/stats");
      });
    });

    it("calls apiFetch for recent invoices with limit", async () => {
      setupApiMocks();
      render(<DashboardPage />);

      await waitFor(() => {
        expect(mockedApiFetch).toHaveBeenCalledWith(
          "/api/v1/invoices?limit=5"
        );
      });
    });
  });
});
