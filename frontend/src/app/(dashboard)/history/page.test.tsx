import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import ProcessingHistoryPage from "./page";
import type { ProcessingHistoryRecord } from "@/types/contracts";

const mockRecords: ProcessingHistoryRecord[] = [
  {
    id: "1",
    invoice_id: "INV-001",
    vendor_name: "US Foods",
    invoice_date: "2024-12-15",
    processed_at: "2024-12-15T14:30:00Z",
    total_amount: 2847.5,
    confidence: "high",
    status: "exported",
    destination: "Restaurant_Invoices.xlsx",
  },
  {
    id: "2",
    invoice_id: "INV-002",
    vendor_name: "Sysco Corp",
    invoice_date: "2024-12-14",
    processed_at: "2024-12-14T10:15:00Z",
    total_amount: 1890.5,
    confidence: "medium",
    status: "ready_for_review",
    destination: null,
  },
  {
    id: "3",
    invoice_id: "INV-003",
    vendor_name: "Performance Food",
    invoice_date: "2024-12-13",
    processed_at: "2024-12-13T09:00:00Z",
    total_amount: 3200.0,
    confidence: "low",
    status: "failed",
    destination: null,
  },
  {
    id: "4",
    invoice_id: "INV-004",
    vendor_name: "Gordon Food Svc",
    invoice_date: "2024-12-12",
    processed_at: "2024-12-12T16:45:00Z",
    total_amount: 1560.75,
    confidence: "high",
    status: "exported",
    destination: "December_Exports.xlsx",
  },
];

vi.mock("@/lib/api", () => ({
  apiFetch: vi.fn(),
}));

import { apiFetch } from "@/lib/api";

const mockedApiFetch = vi.mocked(apiFetch);

function setupApiMocks(records: ProcessingHistoryRecord[] = mockRecords) {
  mockedApiFetch.mockImplementation(() => Promise.resolve({ data: records }));
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ProcessingHistoryPage", () => {
  describe("header section", () => {
    it("renders page title and subtitle", async () => {
      setupApiMocks();
      render(<ProcessingHistoryPage />);

      await waitFor(() => {
        expect(screen.getByText("Processing History")).toBeInTheDocument();
        expect(
          screen.getByText("View and manage all processed invoices")
        ).toBeInTheDocument();
      });
    });

    it("renders Export Logs button with download icon", async () => {
      setupApiMocks();
      render(<ProcessingHistoryPage />);

      await waitFor(() => {
        const exportButton = screen.getByRole("button", {
          name: /export logs/i,
        });
        expect(exportButton).toBeInTheDocument();
      });
    });
  });

  describe("filter bar", () => {
    it("renders search input with placeholder", async () => {
      setupApiMocks();
      render(<ProcessingHistoryPage />);

      await waitFor(() => {
        expect(
          screen.getByPlaceholderText("Search by invoice ID or vendor...")
        ).toBeInTheDocument();
      });
    });

    it("renders filter tab buttons", async () => {
      setupApiMocks();
      render(<ProcessingHistoryPage />);

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "All" })).toBeInTheDocument();
        expect(
          screen.getByRole("button", { name: "Exported" })
        ).toBeInTheDocument();
        expect(
          screen.getByRole("button", { name: "Ready for Review" })
        ).toBeInTheDocument();
        expect(
          screen.getByRole("button", { name: "Failed" })
        ).toBeInTheDocument();
      });
    });

    it("shows All tab as active by default", async () => {
      setupApiMocks();
      render(<ProcessingHistoryPage />);

      await waitFor(() => {
        const allButton = screen.getByRole("button", { name: "All" });
        expect(allButton).toHaveAttribute("data-active", "true");
      });
    });
  });

  describe("data table", () => {
    it("renders table headers", async () => {
      setupApiMocks();
      render(<ProcessingHistoryPage />);

      await waitFor(() => {
        expect(screen.getByText("Invoice ID")).toBeInTheDocument();
        expect(screen.getByText("Vendor")).toBeInTheDocument();
        expect(screen.getByText("Invoice Date")).toBeInTheDocument();
        expect(screen.getByText("Processed")).toBeInTheDocument();
        expect(screen.getByText("Amount")).toBeInTheDocument();
        expect(screen.getByText("Confidence")).toBeInTheDocument();
        expect(screen.getByText("Status")).toBeInTheDocument();
        expect(screen.getByText("Destination")).toBeInTheDocument();
      });
    });

    it("renders invoice rows from API response", async () => {
      setupApiMocks();
      render(<ProcessingHistoryPage />);

      await waitFor(() => {
        expect(screen.getByText("INV-001")).toBeInTheDocument();
        expect(screen.getByText("US Foods")).toBeInTheDocument();
        expect(screen.getByText("INV-002")).toBeInTheDocument();
        expect(screen.getByText("Sysco Corp")).toBeInTheDocument();
        expect(screen.getByText("INV-003")).toBeInTheDocument();
        expect(screen.getByText("Performance Food")).toBeInTheDocument();
        expect(screen.getByText("INV-004")).toBeInTheDocument();
        expect(screen.getByText("Gordon Food Svc")).toBeInTheDocument();
      });
    });

    it("formats amounts with dollar sign and decimals", async () => {
      setupApiMocks();
      render(<ProcessingHistoryPage />);

      await waitFor(() => {
        expect(screen.getByText("$2,847.50")).toBeInTheDocument();
        expect(screen.getByText("$1,890.50")).toBeInTheDocument();
      });
    });

    it("renders confidence badges for each row", async () => {
      setupApiMocks();
      const { container } = render(<ProcessingHistoryPage />);

      await waitFor(() => {
        const badges = container.querySelectorAll(
          "[data-slot='confidence-badge']"
        );
        expect(badges.length).toBe(4);
      });
    });

    it("renders status badges for each row", async () => {
      setupApiMocks();
      const { container } = render(<ProcessingHistoryPage />);

      await waitFor(() => {
        const badges = container.querySelectorAll(
          "[data-slot='status-badge']"
        );
        expect(badges.length).toBe(4);
      });
    });

    it("displays destination filenames or dashes for null", async () => {
      setupApiMocks();
      render(<ProcessingHistoryPage />);

      await waitFor(() => {
        expect(
          screen.getByText("Restaurant_Invoices.xlsx")
        ).toBeInTheDocument();
        expect(
          screen.getByText("December_Exports.xlsx")
        ).toBeInTheDocument();
        expect(screen.getAllByText("---").length).toBe(2);
      });
    });

    it("wraps the table in a GlassCard", async () => {
      setupApiMocks();
      const { container } = render(<ProcessingHistoryPage />);

      await waitFor(() => {
        const glassCards = container.querySelectorAll(
          "[data-slot='glass-card']"
        );
        expect(glassCards.length).toBeGreaterThanOrEqual(1);
      });
    });
  });

  describe("tab filtering", () => {
    it("filters rows when Exported tab is clicked", async () => {
      setupApiMocks();
      render(<ProcessingHistoryPage />);

      await waitFor(() => {
        expect(screen.getByText("INV-001")).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: "Exported" }));

      await waitFor(() => {
        expect(screen.getByText("INV-001")).toBeInTheDocument();
        expect(screen.getByText("INV-004")).toBeInTheDocument();
        expect(screen.queryByText("INV-002")).not.toBeInTheDocument();
        expect(screen.queryByText("INV-003")).not.toBeInTheDocument();
      });
    });

    it("filters rows when Ready for Review tab is clicked", async () => {
      setupApiMocks();
      render(<ProcessingHistoryPage />);

      await waitFor(() => {
        expect(screen.getByText("INV-002")).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: "Ready for Review" }));

      await waitFor(() => {
        expect(screen.getByText("INV-002")).toBeInTheDocument();
        expect(screen.queryByText("INV-001")).not.toBeInTheDocument();
        expect(screen.queryByText("INV-003")).not.toBeInTheDocument();
      });
    });

    it("filters rows when Failed tab is clicked", async () => {
      setupApiMocks();
      render(<ProcessingHistoryPage />);

      await waitFor(() => {
        expect(screen.getByText("INV-003")).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: "Failed" }));

      await waitFor(() => {
        expect(screen.getByText("INV-003")).toBeInTheDocument();
        expect(screen.queryByText("INV-001")).not.toBeInTheDocument();
        expect(screen.queryByText("INV-002")).not.toBeInTheDocument();
      });
    });

    it("shows all rows when All tab is clicked after filtering", async () => {
      setupApiMocks();
      render(<ProcessingHistoryPage />);

      await waitFor(() => {
        expect(screen.getByText("INV-001")).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: "Failed" }));

      await waitFor(() => {
        expect(screen.queryByText("INV-001")).not.toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: "All" }));

      await waitFor(() => {
        expect(screen.getByText("INV-001")).toBeInTheDocument();
        expect(screen.getByText("INV-002")).toBeInTheDocument();
        expect(screen.getByText("INV-003")).toBeInTheDocument();
        expect(screen.getByText("INV-004")).toBeInTheDocument();
      });
    });

    it("updates active tab indicator when switching tabs", async () => {
      setupApiMocks();
      render(<ProcessingHistoryPage />);

      await waitFor(() => {
        expect(screen.getByText("INV-001")).toBeInTheDocument();
      });

      const exportedButton = screen.getByRole("button", { name: "Exported" });
      fireEvent.click(exportedButton);

      expect(exportedButton).toHaveAttribute("data-active", "true");
      expect(screen.getByRole("button", { name: "All" })).toHaveAttribute(
        "data-active",
        "false"
      );
    });
  });

  describe("search functionality", () => {
    it("filters rows by invoice ID search", async () => {
      setupApiMocks();
      render(<ProcessingHistoryPage />);

      await waitFor(() => {
        expect(screen.getByText("INV-001")).toBeInTheDocument();
      });

      const searchInput = screen.getByPlaceholderText(
        "Search by invoice ID or vendor..."
      );
      fireEvent.change(searchInput, { target: { value: "INV-001" } });

      await waitFor(() => {
        expect(screen.getByText("INV-001")).toBeInTheDocument();
        expect(screen.queryByText("INV-002")).not.toBeInTheDocument();
      });
    });

    it("filters rows by vendor name search (case-insensitive)", async () => {
      setupApiMocks();
      render(<ProcessingHistoryPage />);

      await waitFor(() => {
        expect(screen.getByText("US Foods")).toBeInTheDocument();
      });

      const searchInput = screen.getByPlaceholderText(
        "Search by invoice ID or vendor..."
      );
      fireEvent.change(searchInput, { target: { value: "sysco" } });

      await waitFor(() => {
        expect(screen.getByText("Sysco Corp")).toBeInTheDocument();
        expect(screen.queryByText("US Foods")).not.toBeInTheDocument();
      });
    });
  });

  describe("loading state", () => {
    it("shows skeleton elements while data is loading", () => {
      mockedApiFetch.mockImplementation(() => new Promise(() => {}));
      const { container } = render(<ProcessingHistoryPage />);

      const skeletons = container.querySelectorAll("[data-slot='skeleton']");
      expect(skeletons.length).toBeGreaterThan(0);
    });
  });

  describe("empty state", () => {
    it("shows empty message when no records match", async () => {
      setupApiMocks([]);
      render(<ProcessingHistoryPage />);

      await waitFor(() => {
        expect(
          screen.getByText(/no processing history/i)
        ).toBeInTheDocument();
      });
    });
  });

  describe("API integration", () => {
    it("calls apiFetch for processing history", async () => {
      setupApiMocks();
      render(<ProcessingHistoryPage />);

      await waitFor(() => {
        expect(mockedApiFetch).toHaveBeenCalledWith("/api/v1/processing-history");
      });
    });
  });
});
