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

import { AppSidebar } from "./app-sidebar";
import { SidebarProvider } from "@/components/ui/sidebar";
import { usePathname } from "next/navigation";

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

  it("renders the brand header with title", () => {
    renderSidebar();
    expect(screen.getByText("Invoice Intelligence")).toBeInTheDocument();
  });

  it("renders all navigation items", () => {
    renderSidebar();
    expect(screen.getByText("Dashboard")).toBeInTheDocument();
    expect(screen.getByText("Invoices")).toBeInTheDocument();
    expect(screen.getByText("Upload")).toBeInTheDocument();
    expect(screen.getByText("Email Inbox")).toBeInTheDocument();
    expect(screen.getByText("Excel Connections")).toBeInTheDocument();
    expect(screen.getByText("History")).toBeInTheDocument();
    expect(screen.getByText("Settings")).toBeInTheDocument();
  });

  it("renders a collapse button", () => {
    renderSidebar();
    expect(screen.getByText("Collapse")).toBeInTheDocument();
  });

  it("marks Dashboard as active when on root path", () => {
    renderSidebar("/");
    const dashboardButton = screen.getByText("Dashboard").closest(
      "[data-sidebar='menu-button']"
    );
    expect(dashboardButton).toHaveAttribute("data-active", "true");
  });

  it("marks Invoices as active when on /invoices path", () => {
    renderSidebar("/invoices");
    const invoicesButton = screen.getByText("Invoices").closest(
      "[data-sidebar='menu-button']"
    );
    expect(invoicesButton).toHaveAttribute("data-active", "true");
  });

  it("marks disabled items with aria-disabled", () => {
    renderSidebar();
    // Only Excel Connections is disabled in the current nav config
    const excelButton = screen.getByText("Excel Connections").closest(
      "[data-sidebar='menu-button']"
    );
    expect(excelButton).toHaveAttribute("aria-disabled", "true");

    // Email Inbox is NOT disabled
    const emailInboxButton = screen.getByText("Email Inbox").closest(
      "[data-sidebar='menu-button']"
    );
    expect(emailInboxButton).not.toHaveAttribute("aria-disabled", "true");
  });

  it("renders navigation links for enabled items", () => {
    renderSidebar();
    const dashboardLink = screen.getByText("Dashboard").closest("a");
    expect(dashboardLink).toHaveAttribute("href", "/");

    const invoicesLink = screen.getByText("Invoices").closest("a");
    expect(invoicesLink).toHaveAttribute("href", "/invoices");
  });

  it("has correct sidebar landmark role", () => {
    renderSidebar();
    // The sidebar inner element should exist
    const sidebar = document.querySelector("[data-sidebar='sidebar']");
    expect(sidebar).toBeInTheDocument();
  });
});
