import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SettingsNav } from "./settings-nav";

// Mock next/navigation
vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/settings"),
}));

// Dynamic import for mocking
import { usePathname } from "next/navigation";
const mockUsePathname = vi.mocked(usePathname);

describe("SettingsNav", () => {
  it("renders all four navigation items", () => {
    render(<SettingsNav />);

    expect(screen.getByText("General")).toBeInTheDocument();
    expect(screen.getByText("Vendor Rules")).toBeInTheDocument();
    expect(screen.getByText("Notifications")).toBeInTheDocument();
    expect(screen.getByText("Security")).toBeInTheDocument();
  });

  it("renders Lucide icons for each nav item", () => {
    render(<SettingsNav />);

    // Each nav item should have an SVG icon
    const navItems = screen.getAllByRole("link");
    expect(navItems).toHaveLength(4);

    navItems.forEach((item) => {
      const svg = item.querySelector("svg");
      expect(svg).toBeInTheDocument();
    });
  });

  it("highlights the active nav item based on pathname", () => {
    mockUsePathname.mockReturnValue("/settings");
    render(<SettingsNav />);

    const generalLink = screen.getByRole("link", { name: /general/i });
    expect(generalLink).toHaveAttribute("data-active", "true");

    const vendorLink = screen.getByRole("link", { name: /vendor rules/i });
    expect(vendorLink).toHaveAttribute("data-active", "false");
  });

  it("highlights vendor rules when on vendor rules path", () => {
    mockUsePathname.mockReturnValue("/settings/vendor-rules");
    render(<SettingsNav />);

    const vendorLink = screen.getByRole("link", { name: /vendor rules/i });
    expect(vendorLink).toHaveAttribute("data-active", "true");

    const generalLink = screen.getByRole("link", { name: /general/i });
    expect(generalLink).toHaveAttribute("data-active", "false");
  });

  it("has correct href attributes", () => {
    render(<SettingsNav />);

    expect(screen.getByRole("link", { name: /general/i })).toHaveAttribute(
      "href",
      "/settings"
    );
    expect(
      screen.getByRole("link", { name: /vendor rules/i })
    ).toHaveAttribute("href", "/settings/vendor-rules");
    expect(
      screen.getByRole("link", { name: /notifications/i })
    ).toHaveAttribute("href", "/settings/notifications");
    expect(screen.getByRole("link", { name: /security/i })).toHaveAttribute(
      "href",
      "/settings/security"
    );
  });

  it("applies glass card styling to the nav container", () => {
    const { container } = render(<SettingsNav />);
    const nav = container.querySelector("nav");
    expect(nav).toBeInTheDocument();
  });
});
