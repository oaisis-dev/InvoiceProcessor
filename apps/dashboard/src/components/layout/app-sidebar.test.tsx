import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock next/navigation before importing the component
vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/"),
  useSearchParams: vi.fn(() => new URLSearchParams()),
  useRouter: vi.fn(() => ({
    push: vi.fn(),
    back: vi.fn(),
    refresh: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
  })),
  useParams: vi.fn(() => ({})),
  notFound: vi.fn(),
  redirect: vi.fn(),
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

// Mock upload modal context
vi.mock("@/components/upload/upload-modal-context", () => ({
  useUploadModal: vi.fn(() => ({
    isOpen: false,
    open: vi.fn(),
    close: vi.fn(),
  })),
}));

import { AppSidebar } from "./app-sidebar";
import { usePathname } from "next/navigation";
import { useUnreadCountContext } from "@/components/notifications/unread-count-provider";

function renderSidebar(pathname = "/") {
  vi.mocked(usePathname).mockReturnValue(pathname);
  return render(<AppSidebar />);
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
    const homeSpan = screen.getByText("Home");
    expect(homeSpan).toHaveClass("font-bold");
  });

  it("marks Invoices as active when on /invoices path", () => {
    renderSidebar("/invoices");
    const invoicesSpan = screen.getByText("Invoices");
    expect(invoicesSpan).toHaveClass("font-bold");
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
    expect(screen.getByLabelText("Main navigation")).toBeInTheDocument();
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
