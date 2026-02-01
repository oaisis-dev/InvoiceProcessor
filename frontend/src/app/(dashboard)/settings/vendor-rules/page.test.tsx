import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import VendorRulesPage from "./page";

describe("VendorRulesPage", () => {
  it("renders the section heading and subtitle", () => {
    render(<VendorRulesPage />);

    expect(screen.getByText("Vendor Rules & Alerts")).toBeInTheDocument();
    expect(
      screen.getByText("Set price change thresholds for each vendor")
    ).toBeInTheDocument();
  });

  it("renders the Add Vendor button", () => {
    render(<VendorRulesPage />);

    const button = screen.getByRole("button", { name: /add vendor/i });
    expect(button).toBeInTheDocument();
    expect(button.querySelector("svg")).toBeInTheDocument();
  });

  describe("default vendor cards", () => {
    it("renders three default vendors", () => {
      render(<VendorRulesPage />);

      const vendorNameInputs = screen.getAllByLabelText("Vendor Name");
      expect(vendorNameInputs).toHaveLength(3);
    });

    it("renders Sysco Foods with threshold 10", () => {
      render(<VendorRulesPage />);

      const vendorInputs = screen.getAllByLabelText("Vendor Name");
      const thresholdInputs = screen.getAllByLabelText(
        "Price Alert Threshold (%)"
      );

      expect(vendorInputs[0]).toHaveValue("Sysco Foods");
      expect(thresholdInputs[0]).toHaveValue("10");
    });

    it("renders US Foods with threshold 15", () => {
      render(<VendorRulesPage />);

      const vendorInputs = screen.getAllByLabelText("Vendor Name");
      const thresholdInputs = screen.getAllByLabelText(
        "Price Alert Threshold (%)"
      );

      expect(vendorInputs[1]).toHaveValue("US Foods");
      expect(thresholdInputs[1]).toHaveValue("15");
    });

    it("renders Restaurant Depot with threshold 12", () => {
      render(<VendorRulesPage />);

      const vendorInputs = screen.getAllByLabelText("Vendor Name");
      const thresholdInputs = screen.getAllByLabelText(
        "Price Alert Threshold (%)"
      );

      expect(vendorInputs[2]).toHaveValue("Restaurant Depot");
      expect(thresholdInputs[2]).toHaveValue("12");
    });

    it("renders a delete button for each vendor", () => {
      render(<VendorRulesPage />);

      const deleteButtons = screen.getAllByRole("button", {
        name: /delete vendor/i,
      });
      expect(deleteButtons).toHaveLength(3);
      deleteButtons.forEach((btn) => {
        expect(btn.querySelector("svg")).toBeInTheDocument();
      });
    });
  });

  describe("add/remove vendors dynamically", () => {
    it("adds a new vendor when clicking Add Vendor", async () => {
      const user = userEvent.setup();
      render(<VendorRulesPage />);

      const addButton = screen.getByRole("button", { name: /add vendor/i });
      await user.click(addButton);

      const vendorInputs = screen.getAllByLabelText("Vendor Name");
      expect(vendorInputs).toHaveLength(4);
    });

    it("removes a vendor when clicking the delete button", async () => {
      const user = userEvent.setup();
      render(<VendorRulesPage />);

      const deleteButtons = screen.getAllByRole("button", {
        name: /delete vendor/i,
      });
      await user.click(deleteButtons[0]);

      const vendorInputs = screen.getAllByLabelText("Vendor Name");
      expect(vendorInputs).toHaveLength(2);

      // Sysco Foods should be removed
      expect(screen.queryByDisplayValue("Sysco Foods")).not.toBeInTheDocument();
    });

    it("updates vendor name when typing", async () => {
      const user = userEvent.setup();
      render(<VendorRulesPage />);

      const vendorInputs = screen.getAllByLabelText("Vendor Name");
      await user.clear(vendorInputs[0]);
      await user.type(vendorInputs[0], "New Vendor");

      expect(vendorInputs[0]).toHaveValue("New Vendor");
    });

    it("updates threshold when typing", async () => {
      const user = userEvent.setup();
      render(<VendorRulesPage />);

      const thresholdInputs = screen.getAllByLabelText(
        "Price Alert Threshold (%)"
      );
      await user.clear(thresholdInputs[0]);
      await user.type(thresholdInputs[0], "25");

      expect(thresholdInputs[0]).toHaveValue("25");
    });
  });

  describe("Line Item Categorization section", () => {
    it("renders the section heading", () => {
      render(<VendorRulesPage />);

      expect(screen.getByText("Line Item Categorization")).toBeInTheDocument();
    });

    it("renders the section description", () => {
      render(<VendorRulesPage />);

      expect(
        screen.getByText(
          "Define how line items should be categorized for accounting"
        )
      ).toBeInTheDocument();
    });

    it("renders three category toggles", () => {
      render(<VendorRulesPage />);

      expect(screen.getByText("Food & Beverage")).toBeInTheDocument();
      expect(screen.getByText("Paper Goods")).toBeInTheDocument();
      expect(screen.getByText("Cleaning Supplies")).toBeInTheDocument();
    });

    it("renders all toggles as checked by default", () => {
      render(<VendorRulesPage />);

      const switches = screen.getAllByRole("switch");
      switches.forEach((sw) => {
        expect(sw).toHaveAttribute("data-state", "checked");
      });
    });

    it("toggles a category off when clicked", async () => {
      const user = userEvent.setup();
      render(<VendorRulesPage />);

      const switches = screen.getAllByRole("switch");
      await user.click(switches[0]);

      expect(switches[0]).toHaveAttribute("data-state", "unchecked");
    });
  });

  describe("Save Changes button", () => {
    it("renders the Save Changes button", () => {
      render(<VendorRulesPage />);

      const button = screen.getByRole("button", { name: /save changes/i });
      expect(button).toBeInTheDocument();
    });

    it("has a Save icon inside the button", () => {
      render(<VendorRulesPage />);

      const button = screen.getByRole("button", { name: /save changes/i });
      const svg = button.querySelector("svg");
      expect(svg).toBeInTheDocument();
    });
  });
});
