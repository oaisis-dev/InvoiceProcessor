import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axe, toHaveNoViolations } from "jest-axe";
import type { VendorRule } from "@/types/database";

expect.extend(toHaveNoViolations);

vi.mock("@/lib/api-client", () => ({
  createVendorRule: vi.fn(),
  updateVendorRule: vi.fn(),
  deleteVendorRule: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

import { VendorRulesClient } from "./vendor-rules-client";

const initialRules: VendorRule[] = [
  {
    id: "vr-1",
    org_id: "org-1",
    vendor_name: "US Foods",
    is_active: true,
    field_mappings: {},
    category_overrides: {
      default_category: "Food",
      default_account: 5000,
    },
    approved_emails: ["ap@usfoods.com"],
    created_at: "2025-01-01T00:00:00Z",
    updated_at: "2025-01-01T00:00:00Z",
  },
];

describe("VendorRulesClient accessibility", () => {
  it("has no obvious accessibility violations in the default state", async () => {
    const { container } = render(
      <VendorRulesClient initialRules={initialRules} />
    );

    const results = await axe(container, {
      rules: {
        "color-contrast": { enabled: false },
      },
    });

    expect(results).toHaveNoViolations();
  });

  it("has no obvious accessibility violations with delete dialog open", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <VendorRulesClient initialRules={initialRules} />
    );

    await user.click(screen.getByRole("button", { name: "Delete US Foods" }));

    const dialog = await screen.findByRole("alertdialog", {
      name: "Delete Vendor Rule",
    });
    expect(dialog).toBeInTheDocument();

    const results = await axe(container, {
      rules: {
        "color-contrast": { enabled: false },
      },
    });

    expect(results).toHaveNoViolations();
  });
});
