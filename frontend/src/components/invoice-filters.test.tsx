import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// Mock next/navigation
const mockPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => "/invoices",
  useSearchParams: () => new URLSearchParams(),
}));

// Mock api-client
vi.mock("@/lib/api-client", () => ({
  exportByCategory: vi.fn(),
}));

import { InvoiceFilters } from "./invoice-filters";

describe("InvoiceFilters duplicate dropdown", () => {
  it("renders a duplicate status filter dropdown", () => {
    render(<InvoiceFilters />);
    const trigger = screen.getByRole("combobox", {
      name: "Filter by duplicate status",
    });
    expect(trigger).toBeInTheDocument();
  });

  it("uses 'All' as the default label, not 'All Duplicates'", () => {
    render(<InvoiceFilters />);
    const trigger = screen.getByRole("combobox", {
      name: "Filter by duplicate status",
    });
    // The placeholder/default should be "All", not "All Duplicates"
    expect(trigger.textContent).not.toContain("All Duplicates");
  });

  it("does not have any option labeled 'All Duplicates'", () => {
    const { container } = render(<InvoiceFilters />);
    // Check that no select option contains the misleading label
    const allText = container.textContent ?? "";
    expect(allText).not.toContain("All Duplicates");
  });
});
