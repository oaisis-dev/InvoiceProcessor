import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

// Mock next/navigation
vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/"),
}));

// Mock Clerk's UserButton since it requires ClerkProvider context
vi.mock("@clerk/nextjs", () => ({
  UserButton: () => <div data-testid="clerk-user-button">UserButton</div>,
}));

import { AppHeader } from "./app-header";

describe("AppHeader", () => {
  it("renders the page title", () => {
    render(<AppHeader title="Dashboard" subtitle="Welcome back! Here's your overview" />);
    expect(screen.getByText("Dashboard")).toBeInTheDocument();
  });

  it("renders the subtitle", () => {
    render(<AppHeader title="Dashboard" subtitle="Welcome back! Here's your overview" />);
    expect(screen.getByText("Welcome back! Here's your overview")).toBeInTheDocument();
  });

  it("renders the search input", () => {
    render(<AppHeader title="Dashboard" subtitle="Overview" />);
    expect(screen.getByPlaceholderText("Search invoices...")).toBeInTheDocument();
  });

  it("renders the notification bell button", () => {
    render(<AppHeader title="Dashboard" subtitle="Overview" />);
    const notifButton = screen.getByRole("button", { name: /notifications/i });
    expect(notifButton).toBeInTheDocument();
  });

  it("renders the Clerk UserButton", () => {
    render(<AppHeader title="Dashboard" subtitle="Overview" />);
    expect(screen.getByTestId("clerk-user-button")).toBeInTheDocument();
  });

  it("renders notification indicator dot", () => {
    render(<AppHeader title="Dashboard" subtitle="Overview" />);
    const dot = document.querySelector("[data-testid='notification-dot']");
    expect(dot).toBeInTheDocument();
  });

  it("search input has correct accessible role", () => {
    render(<AppHeader title="Dashboard" subtitle="Overview" />);
    const searchInput = screen.getByPlaceholderText("Search invoices...");
    expect(searchInput).toHaveAttribute("type", "search");
  });
});
