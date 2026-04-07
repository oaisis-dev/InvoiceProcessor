import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

// Mock next/navigation
vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/"),
}));

// Mock Clerk's UserButton via next/dynamic
vi.mock("@clerk/nextjs", () => ({
  UserButton: () => <div data-testid="clerk-user-button">UserButton</div>,
}));

// Mock NotificationCenter since it depends on Supabase/Clerk context
vi.mock("@/components/notifications/notification-center", () => ({
  NotificationCenter: () => <div data-testid="notification-center">NotificationCenter</div>,
}));

// Mock OpenSearchButton since it depends on SearchProvider context
vi.mock("@/components/search/open-search-button", () => ({
  OpenSearchButton: () => <div data-testid="open-search-button">OpenSearchButton</div>,
}));

import { AppHeader } from "./app-header";

describe("AppHeader", () => {
  it("renders the search button", () => {
    render(<AppHeader title="Dashboard" subtitle="Overview" />);
    expect(screen.getByTestId("open-search-button")).toBeInTheDocument();
  });

  it("renders the NotificationCenter", () => {
    render(<AppHeader title="Dashboard" subtitle="Overview" />);
    expect(screen.getByTestId("notification-center")).toBeInTheDocument();
  });

  it("sets aria-label from title + subtitle", () => {
    render(<AppHeader title="Dashboard" subtitle="Overview" />);
    expect(screen.getByRole("banner")).toHaveAttribute(
      "aria-label",
      "Dashboard — Overview",
    );
  });
});
