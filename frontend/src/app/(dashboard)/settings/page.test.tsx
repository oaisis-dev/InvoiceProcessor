import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import GeneralSettingsPage from "./page";

describe("GeneralSettingsPage", () => {
  it("renders the page title and subtitle", () => {
    render(<GeneralSettingsPage />);

    expect(screen.getByText("Settings")).toBeInTheDocument();
    expect(
      screen.getByText("Configure your invoice processing preferences")
    ).toBeInTheDocument();
  });

  describe("Business Information card", () => {
    it("renders the Business Information heading", () => {
      render(<GeneralSettingsPage />);
      expect(screen.getByText("Business Information")).toBeInTheDocument();
    });

    it("renders Business Name input with default value", () => {
      render(<GeneralSettingsPage />);

      const input = screen.getByLabelText("Business Name");
      expect(input).toBeInTheDocument();
      expect(input).toHaveValue("My Restaurant Group");
    });

    it("renders Default Tax Rate input with default value", () => {
      render(<GeneralSettingsPage />);

      const input = screen.getByLabelText("Default Tax Rate (%)");
      expect(input).toBeInTheDocument();
      expect(input).toHaveValue("8.0");
    });

    it("renders Currency input with default value", () => {
      render(<GeneralSettingsPage />);

      const input = screen.getByLabelText("Currency");
      expect(input).toBeInTheDocument();
      expect(input).toHaveValue("USD");
    });

    it("renders tax rate and currency inputs side by side", () => {
      render(<GeneralSettingsPage />);

      const taxInput = screen.getByLabelText("Default Tax Rate (%)");
      const currencyInput = screen.getByLabelText("Currency");

      // Both inputs should be within a grid container
      const taxParent = taxInput.closest("[data-slot='field']");
      const currencyParent = currencyInput.closest("[data-slot='field']");
      expect(taxParent?.parentElement).toBe(currencyParent?.parentElement);
    });
  });

  describe("Multi-Location Configuration card", () => {
    it("renders the Multi-Location Configuration heading", () => {
      render(<GeneralSettingsPage />);
      expect(
        screen.getByText("Multi-Location Configuration")
      ).toBeInTheDocument();
    });

    it("renders the toggle switch with label", () => {
      render(<GeneralSettingsPage />);

      expect(
        screen.getByText("Enable Multi-Location Support")
      ).toBeInTheDocument();
      expect(
        screen.getByText("Track invoices by location")
      ).toBeInTheDocument();
      expect(screen.getByRole("switch")).toBeInTheDocument();
    });

    it("renders Default Location input", () => {
      render(<GeneralSettingsPage />);

      const input = screen.getByLabelText("Default Location");
      expect(input).toBeInTheDocument();
      expect(input).toHaveValue("Main Location");
    });
  });

  describe("Save Changes button", () => {
    it("renders the Save Changes button", () => {
      render(<GeneralSettingsPage />);

      const button = screen.getByRole("button", { name: /save changes/i });
      expect(button).toBeInTheDocument();
    });

    it("has a Save icon inside the button", () => {
      render(<GeneralSettingsPage />);

      const button = screen.getByRole("button", { name: /save changes/i });
      const svg = button.querySelector("svg");
      expect(svg).toBeInTheDocument();
    });
  });
});
