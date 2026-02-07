import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import InvoicesPage from "./page";
import type { InvoiceSummary } from "@/types/contracts";

// Mock next/navigation
const mockPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

// Mock the API module
vi.mock("@/lib/api", () => ({
  apiFetch: vi.fn(),
}));

import { apiFetch } from "@/lib/api";

const mockedApiFetch = vi.mocked(apiFetch);

const mockInvoices: InvoiceSummary[] = [
  {
    id: "1",
    invoice_id: "INV-2024-001",
    vendor_name: "Sysco Foods",
    invoice_date: "2024-01-21",
    total_amount: 2847.5,
    confidence: "high",
    status: "approved",
  },
  {
    id: "2",
    invoice_id: "INV-2024-002",
    vendor_name: "US Foods",
    invoice_date: "2024-01-21",
    total_amount: 1923.0,
    confidence: "medium",
    status: "ready_for_review",
  },
  {
    id: "3",
    invoice_id: "INV-2024-003",
    vendor_name: "Restaurant Depot",
    invoice_date: "2024-01-20",
    total_amount: 3456.75,
    confidence: "high",
    status: "approved",
  },
];

function setupApiMock(invoices: InvoiceSummary[] = mockInvoices) {
  mockedApiFetch.mockResolvedValue({ data: invoices });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("InvoicesPage", () => {
  describe("page header", () => {
    it("renders 'All Invoices' heading", async () => {
      setupApiMock();
      render(<InvoicesPage />);

      await waitFor(() => {
        expect(
          screen.getByRole("heading", { name: "All Invoices" })
        ).toBeInTheDocument();
      });
    });

    it("renders subtitle text", async () => {
      setupApiMock();
      render(<InvoicesPage />);

      await waitFor(() => {
        expect(
          screen.getByText("View and manage all invoices")
        ).toBeInTheDocument();
      });
    });
  });

  describe("search and filters", () => {
    it("renders a search input with placeholder", async () => {
      setupApiMock();
      render(<InvoicesPage />);

      await waitFor(() => {
        expect(
          screen.getByPlaceholderText("Search invoices...")
        ).toBeInTheDocument();
      });
    });

    it("renders a Filters button", async () => {
      setupApiMock();
      render(<InvoicesPage />);

      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: /filters/i })
        ).toBeInTheDocument();
      });
    });

    it("calls API with search query when typing", async () => {
      setupApiMock();
      render(<InvoicesPage />);

      await waitFor(() => {
        expect(screen.getByPlaceholderText("Search invoices...")).toBeInTheDocument();
      });

      const searchInput = screen.getByPlaceholderText("Search invoices...");
      fireEvent.change(searchInput, { target: { value: "Sysco" } });

      await waitFor(() => {
        expect(mockedApiFetch).toHaveBeenCalledWith(
          expect.stringContaining("search=Sysco")
        );
      });
    });
  });

  describe("invoice cards grid", () => {
    it("renders invoice cards using GlassCard component", async () => {
      setupApiMock();
      const { container } = render(<InvoicesPage />);

      await waitFor(() => {
        const glassCards = container.querySelectorAll(
          "[data-slot='glass-card']"
        );
        // 1 search bar card + 3 invoice cards = 4
        expect(glassCards.length).toBe(4);
      });
    });

    it("renders 3-column grid layout on large screens", async () => {
      setupApiMock();
      const { container } = render(<InvoicesPage />);

      await waitFor(() => {
        const grid = container.querySelector("[data-slot='invoices-grid']");
        expect(grid).toBeInTheDocument();
      });
    });

    it("renders invoice ID for each card", async () => {
      setupApiMock();
      render(<InvoicesPage />);

      await waitFor(() => {
        expect(screen.getByText("INV-2024-001")).toBeInTheDocument();
        expect(screen.getByText("INV-2024-002")).toBeInTheDocument();
        expect(screen.getByText("INV-2024-003")).toBeInTheDocument();
      });
    });

    it("renders vendor name for each card", async () => {
      setupApiMock();
      render(<InvoicesPage />);

      await waitFor(() => {
        expect(screen.getByText("Sysco Foods")).toBeInTheDocument();
        expect(screen.getByText("US Foods")).toBeInTheDocument();
        expect(screen.getByText("Restaurant Depot")).toBeInTheDocument();
      });
    });

    it("renders date for each card", async () => {
      setupApiMock();
      render(<InvoicesPage />);

      await waitFor(() => {
        const formatDate = (value: string) =>
          new Date(value).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
          });
        const jan21 = formatDate("2024-01-21");
        const jan20 = formatDate("2024-01-20");
        // Two invoices share Jan 21, 2024
        const jan21Elements = screen.getAllByText(jan21);
        expect(jan21Elements.length).toBe(2);
        expect(screen.getByText(jan20)).toBeInTheDocument();
      });
    });

    it("renders formatted amounts", async () => {
      setupApiMock();
      render(<InvoicesPage />);

      await waitFor(() => {
        expect(screen.getByText("$2,847.50")).toBeInTheDocument();
        expect(screen.getByText("$1,923.00")).toBeInTheDocument();
        expect(screen.getByText("$3,456.75")).toBeInTheDocument();
      });
    });

    it("renders status badges", async () => {
      setupApiMock();
      const { container } = render(<InvoicesPage />);

      await waitFor(() => {
        const statusBadges = container.querySelectorAll(
          "[data-slot='status-badge']"
        );
        expect(statusBadges.length).toBe(3);
      });
    });

    it("renders document icon for each card", async () => {
      setupApiMock();
      const { container } = render(<InvoicesPage />);

      await waitFor(() => {
        const docIcons = container.querySelectorAll(
          "[data-slot='invoice-doc-icon']"
        );
        expect(docIcons.length).toBe(3);
      });
    });

    it("renders three-dot menu button for each card", async () => {
      setupApiMock();
      const { container } = render(<InvoicesPage />);

      await waitFor(() => {
        const menuButtons = container.querySelectorAll(
          "[data-slot='invoice-menu-button']"
        );
        expect(menuButtons.length).toBe(3);
      });
    });
  });

  describe("action buttons", () => {
    it("renders View button for each invoice", async () => {
      setupApiMock();
      render(<InvoicesPage />);

      await waitFor(() => {
        const viewButtons = screen.getAllByRole("button", { name: /view/i });
        expect(viewButtons.length).toBe(3);
      });
    });

    it("renders Export button for each invoice", async () => {
      setupApiMock();
      render(<InvoicesPage />);

      await waitFor(() => {
        const exportButtons = screen.getAllByRole("button", {
          name: /export/i,
        });
        expect(exportButtons.length).toBe(3);
      });
    });

    it("navigates to invoice detail on View click", async () => {
      setupApiMock();
      render(<InvoicesPage />);

      await waitFor(() => {
        expect(screen.getAllByRole("button", { name: /view/i })).toHaveLength(3);
      });

      const viewButtons = screen.getAllByRole("button", { name: /view/i });
      fireEvent.click(viewButtons[0]);

      expect(mockPush).toHaveBeenCalledWith("/invoices/1");
    });
  });

  describe("loading state", () => {
    it("shows skeleton cards while loading", () => {
      mockedApiFetch.mockImplementation(() => new Promise(() => {}));
      const { container } = render(<InvoicesPage />);

      const skeletons = container.querySelectorAll("[data-slot='skeleton']");
      expect(skeletons.length).toBeGreaterThan(0);
    });
  });

  describe("empty state", () => {
    it("shows empty message when no invoices", async () => {
      setupApiMock([]);
      render(<InvoicesPage />);

      await waitFor(() => {
        expect(screen.getByText(/no invoices found/i)).toBeInTheDocument();
      });
    });
  });

  describe("API integration", () => {
    it("fetches invoices on mount", async () => {
      setupApiMock();
      render(<InvoicesPage />);

      await waitFor(() => {
        expect(mockedApiFetch).toHaveBeenCalledWith("/api/v1/invoices");
      });
    });
  });
});
