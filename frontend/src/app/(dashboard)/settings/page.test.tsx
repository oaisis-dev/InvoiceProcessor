import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import type { Organization } from "@/types/database";

// ---------------------------------------------------------------------------
// Mock the Supabase query layer and API client
// ---------------------------------------------------------------------------

const mockOrg: Organization = {
  id: "org-1",
  name: "Twin Peaks Restaurant",
  slug: "twin-peaks",
  logo_url: null,
  settings: {
    default_export_format: "xlsx",
    auto_approve_threshold: 95,
    email_notifications: {
      on_upload: true,
      on_approval: true,
      on_export: false,
      on_failure: true,
    },
  },
  created_at: "2024-01-01T00:00:00Z",
  updated_at: "2024-01-01T00:00:00Z",
};

vi.mock("@/lib/queries/settings", () => ({
  getOrgSettings: vi.fn(),
}));

vi.mock("@/lib/api-client", () => ({
  updateOrgSettings: vi.fn(),
}));

// Mock sonner to prevent portal issues
vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

import { getOrgSettings } from "@/lib/queries/settings";
import GeneralSettingsPage from "./page";

const mockedGetOrgSettings = vi.mocked(getOrgSettings);

beforeEach(() => {
  vi.clearAllMocks();
  mockedGetOrgSettings.mockResolvedValue(mockOrg);
});

describe("GeneralSettingsPage", () => {
  it("renders the page title and subtitle", async () => {
    const Component = await GeneralSettingsPage();
    render(Component);

    expect(screen.getByText("Settings")).toBeInTheDocument();
    expect(
      screen.getByText("Configure your invoice processing preferences")
    ).toBeInTheDocument();
  });

  describe("Organization Information card", () => {
    it("renders the Organization Information heading", async () => {
      const Component = await GeneralSettingsPage();
      render(Component);
      expect(
        screen.getByText("Organization Information")
      ).toBeInTheDocument();
    });

    it("renders Organization Name input with value from query", async () => {
      const Component = await GeneralSettingsPage();
      render(Component);

      const input = screen.getByLabelText("Organization Name");
      expect(input).toBeInTheDocument();
      expect(input).toHaveValue("Twin Peaks Restaurant");
    });
  });

  describe("Export & Processing card", () => {
    it("renders the Export & Processing heading", async () => {
      const Component = await GeneralSettingsPage();
      render(Component);
      expect(
        screen.getByText("Export & Processing")
      ).toBeInTheDocument();
    });

    it("renders Default Export Format selector", async () => {
      const Component = await GeneralSettingsPage();
      render(Component);

      const select = screen.getByLabelText("Default Export Format");
      expect(select).toBeInTheDocument();
    });

    it("renders Auto-Approve Threshold input", async () => {
      const Component = await GeneralSettingsPage();
      render(Component);

      const input = screen.getByLabelText("Auto-Approve Threshold (%)");
      expect(input).toBeInTheDocument();
      expect(input).toHaveValue(95);
    });
  });

  describe("Email Notifications card", () => {
    it("renders the Email Notifications heading", async () => {
      const Component = await GeneralSettingsPage();
      render(Component);
      expect(screen.getByText("Email Notifications")).toBeInTheDocument();
    });

    it("renders notification toggle labels", async () => {
      const Component = await GeneralSettingsPage();
      render(Component);

      expect(screen.getByText("Invoice Uploaded")).toBeInTheDocument();
      expect(screen.getByText("Invoice Approved")).toBeInTheDocument();
      expect(screen.getByText("Invoice Exported")).toBeInTheDocument();
      expect(screen.getByText("Processing Failed")).toBeInTheDocument();
    });

    it("renders switches for notification toggles", async () => {
      const Component = await GeneralSettingsPage();
      render(Component);

      const switches = screen.getAllByRole("switch");
      expect(switches.length).toBe(4);
    });
  });

  describe("Save Changes button", () => {
    it("renders the Save Changes button", async () => {
      const Component = await GeneralSettingsPage();
      render(Component);

      const button = screen.getByRole("button", { name: /save changes/i });
      expect(button).toBeInTheDocument();
    });

    it("has a Save icon inside the button", async () => {
      const Component = await GeneralSettingsPage();
      render(Component);

      const button = screen.getByRole("button", { name: /save changes/i });
      const svg = button.querySelector("svg");
      expect(svg).toBeInTheDocument();
    });
  });

  describe("null org fallback", () => {
    it("renders with empty values when org is null", async () => {
      mockedGetOrgSettings.mockResolvedValue(null);
      const Component = await GeneralSettingsPage();
      render(Component);

      const input = screen.getByLabelText("Organization Name");
      expect(input).toHaveValue("");
    });
  });
});
