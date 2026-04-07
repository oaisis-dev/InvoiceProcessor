import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock next/navigation before importing the component
vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/"),
}));

// Mock use-mobile hook to avoid matchMedia issues in jsdom
vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: vi.fn(() => false),
}));

// Mock unread count provider
vi.mock("@/components/notifications/unread-count-provider", () => ({
  useUnreadCountContext: vi.fn(() => ({
    count: 0,
    refresh: vi.fn(),
  })),
}));

import { AppSidebar } from "./app-sidebar";
import { SidebarProvider } from "@/components/ui/sidebar";
import { usePathname } from "next/navigation";
import { useUnreadCountContext } from "@/components/notifications/unread-count-provider";

function renderSidebar(pathname = "/") {
  vi.mocked(usePathname).mockReturnValue(pathname);
  return render(
    <SidebarProvider defaultOpen>
      <AppSidebar />
    </SidebarProvider>
  );
}

describe("AppSidebar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders all navigation items", () => {
    renderSidebar();
    expect(screen.getByText("Home")).toBeInTheDocument();
    expect(screen.getByText("Invoices")).toBeInTheDocument();
    expect(screen.getByText("Upload")).toBeInTheDocument();
    expect(screen.getByText("History")).toBeInTheDocument();
    expect(screen.getByText("Email Inbox")).toBeInTheDocument();
    expect(screen.getByText("Settings")).toBeInTheDocument();
  });

  it("renders section labels", () => {
    renderSidebar();
    expect(screen.getByText("Invoice Processing")).toBeInTheDocument();
    expect(screen.getByText("Inbox")).toBeInTheDocument();
  });

  it("marks Home as active when on /home path", () => {
    renderSidebar("/home");
    const homeButton = screen.getByText("Home").closest(
      "[data-sidebar='menu-button']"
    );
    expect(homeButton).toHaveAttribute("data-active", "true");
  });

  it("marks Invoices as active when on /invoices path", () => {
    renderSidebar("/invoices");
    const invoicesButton = screen.getByText("Invoices").closest(
      "[data-sidebar='menu-button']"
    );
    expect(invoicesButton).toHaveAttribute("data-active", "true");
  });

  it("renders navigation links for items", () => {
    renderSidebar();
    const homeLink = screen.getByText("Home").closest("a");
    expect(homeLink).toHaveAttribute("href", "/home");

    const invoicesLink = screen.getByText("Invoices").closest("a");
    expect(invoicesLink).toHaveAttribute("href", "/invoices");
  });

  it("has correct sidebar landmark", () => {
    renderSidebar();
    const sidebar = document.querySelector("[data-sidebar='sidebar']");
    expect(sidebar).toBeInTheDocument();
  });

  it("shows unread count badge on Home when count > 0", () => {
    vi.mocked(useUnreadCountContext).mockReturnValue({
      count: 5,
      refresh: vi.fn(),
    });
    renderSidebar();
    expect(screen.getByText("5")).toBeInTheDocument();
  });

  it("does not show badge when unread count is 0", () => {
    vi.mocked(useUnreadCountContext).mockReturnValue({
      count: 0,
      refresh: vi.fn(),
    });
    renderSidebar();
    // No badge with "0" should be rendered
    expect(screen.queryByText("0")).not.toBeInTheDocument();
  });
});
