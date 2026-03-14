import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi, beforeEach } from "vitest";
import type { VendorRule } from "@/types/database";

vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

// ---------------------------------------------------------------------------
// Mock the query layer and API client
// ---------------------------------------------------------------------------

const mockRules: VendorRule[] = [
  {
    id: "rule-1",
    org_id: "org-1",
    vendor_name: "Sysco*",
    is_active: true,
    field_mappings: {},
    category_overrides: { default_category: "Food & Beverage", default_account: 5000 },
    approved_emails: ["orders@sysco.com"],
    created_at: "2024-01-01T00:00:00Z",
    updated_at: "2024-01-01T00:00:00Z",
  },
  {
    id: "rule-2",
    org_id: "org-1",
    vendor_name: "US Foods",
    is_active: true,
    field_mappings: {},
    category_overrides: { default_category: "Food & Beverage" },
    approved_emails: [],
    created_at: "2024-01-02T00:00:00Z",
    updated_at: "2024-01-02T00:00:00Z",
  },
  {
    id: "rule-3",
    org_id: "org-1",
    vendor_name: "Restaurant Depot",
    is_active: true,
    field_mappings: {},
    category_overrides: { default_category: "Paper Goods" },
    approved_emails: ["invoices@rdepot.com", "billing@rdepot.com", "extra@rdepot.com"],
    created_at: "2024-01-03T00:00:00Z",
    updated_at: "2024-01-03T00:00:00Z",
  },
];

vi.mock("@/lib/queries/settings", () => ({
  getCurrentUserRole: vi.fn(),
  getVendorRules: vi.fn(),
}));

vi.mock("@/lib/api-client", () => ({
  createVendorRule: vi.fn(),
  updateVendorRule: vi.fn(),
  deleteVendorRule: vi.fn(),
}));

// Mock sonner to prevent portal issues
vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

import { redirect } from "next/navigation";
import { getCurrentUserRole, getVendorRules } from "@/lib/queries/settings";
import VendorRulesPage from "./page";

const mockedRedirect = vi.mocked(redirect);
const mockedGetCurrentUserRole = vi.mocked(getCurrentUserRole);
const mockedGetVendorRules = vi.mocked(getVendorRules);

beforeEach(() => {
  vi.clearAllMocks();
  mockedGetCurrentUserRole.mockResolvedValue("manager");
  mockedGetVendorRules.mockResolvedValue(mockRules);
});

describe("VendorRulesPage", () => {
  it("redirects staff away from vendor rules", async () => {
    mockedGetCurrentUserRole.mockResolvedValue("staff");

    await expect(VendorRulesPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockedRedirect).toHaveBeenCalledWith("/invoices");
  });

  it("renders the page heading and subtitle", async () => {
    const Component = await VendorRulesPage();
    render(Component);

    expect(screen.getByText("Vendor Rules")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Configure automatic categorization and account mapping for vendors"
      )
    ).toBeInTheDocument();
  });

  it("renders the Add Rule button", async () => {
    const Component = await VendorRulesPage();
    render(Component);

    const button = screen.getByRole("button", { name: /add rule/i });
    expect(button).toBeInTheDocument();
    expect(button.querySelector("svg")).toBeInTheDocument();
  });

  describe("vendor rules table", () => {
    it("renders vendor names from query data", async () => {
      const Component = await VendorRulesPage();
      render(Component);

      expect(screen.getByText("Sysco*")).toBeInTheDocument();
      expect(screen.getByText("US Foods")).toBeInTheDocument();
      expect(screen.getByText("Restaurant Depot")).toBeInTheDocument();
    });

    it("renders table headers", async () => {
      const Component = await VendorRulesPage();
      render(Component);

      expect(screen.getByText("Vendor Pattern")).toBeInTheDocument();
      expect(screen.getByText("Category")).toBeInTheDocument();
      expect(screen.getByText("Account")).toBeInTheDocument();
      expect(screen.getByText("Approved Emails")).toBeInTheDocument();
      expect(screen.getByText("Actions")).toBeInTheDocument();
    });

    it("renders category display from category_overrides", async () => {
      const Component = await VendorRulesPage();
      render(Component);

      // Two rules share "Food & Beverage" so use getAllByText
      const foodEntries = screen.getAllByText("Food & Beverage");
      expect(foodEntries.length).toBe(2);
      expect(screen.getByText("Paper Goods")).toBeInTheDocument();
    });

    it("renders edit and delete buttons for each rule", async () => {
      const Component = await VendorRulesPage();
      render(Component);

      const editButtons = screen.getAllByRole("button", {
        name: /edit /i,
      });
      expect(editButtons).toHaveLength(3);

      const deleteButtons = screen.getAllByRole("button", {
        name: /delete /i,
      });
      expect(deleteButtons).toHaveLength(3);
    });

    it("renders email badges for approved emails", async () => {
      const Component = await VendorRulesPage();
      render(Component);

      expect(screen.getByText("orders@sysco.com")).toBeInTheDocument();
      // Restaurant Depot has 3 emails, only 2 shown + a "+1 more" badge
      expect(screen.getByText("invoices@rdepot.com")).toBeInTheDocument();
      expect(screen.getByText("billing@rdepot.com")).toBeInTheDocument();
      expect(screen.getByText("+1 more")).toBeInTheDocument();
    });
  });

  describe("Add Rule form", () => {
    it("shows the form when clicking Add Rule", async () => {
      const user = userEvent.setup();
      const Component = await VendorRulesPage();
      render(Component);

      const addButton = screen.getByRole("button", { name: /add rule/i });
      await user.click(addButton);

      expect(screen.getByText("Add Vendor Rule")).toBeInTheDocument();
      expect(
        screen.getByLabelText(/vendor name pattern/i)
      ).toBeInTheDocument();
    });

    it("hides the Add Rule button when form is open", async () => {
      const user = userEvent.setup();
      const Component = await VendorRulesPage();
      render(Component);

      const addButton = screen.getByRole("button", { name: /add rule/i });
      await user.click(addButton);

      expect(
        screen.queryByRole("button", { name: /add rule/i })
      ).not.toBeInTheDocument();
    });

    it("can close the form with the Cancel button", async () => {
      const user = userEvent.setup();
      const Component = await VendorRulesPage();
      render(Component);

      await user.click(screen.getByRole("button", { name: /add rule/i }));
      expect(screen.getByText("Add Vendor Rule")).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /cancel/i }));
      expect(
        screen.queryByText("Add Vendor Rule")
      ).not.toBeInTheDocument();
    });
  });

  describe("empty state", () => {
    it("renders empty state when no rules exist", async () => {
      mockedGetVendorRules.mockResolvedValue([]);
      const Component = await VendorRulesPage();
      render(Component);

      expect(screen.getByText("No vendor rules yet")).toBeInTheDocument();
    });
  });
});
