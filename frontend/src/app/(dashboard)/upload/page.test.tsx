import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import UploadPage from "./page";

// Mock the API module
vi.mock("@/lib/api", () => ({
  apiFetch: vi.fn(),
}));

// Mock tooltip components (Radix portals don't work in jsdom)
vi.mock("@/components/ui/tooltip", () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipTrigger: ({
    children,
    ...props
  }: {
    children: React.ReactNode;
    asChild?: boolean;
  }) => <span {...props}>{children}</span>,
  TooltipContent: ({ children }: { children: React.ReactNode }) => (
    <span role="tooltip">{children}</span>
  ),
  TooltipProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("UploadPage", () => {
  describe("page structure", () => {
    it("renders two GlassCard sections", () => {
      const { container } = render(<UploadPage />);
      const glassCards = container.querySelectorAll(
        "[data-slot='glass-card']"
      );
      expect(glassCards.length).toBe(2);
    });
  });

  describe("Upload Invoices section", () => {
    it("renders 'Upload Invoices' heading", () => {
      render(<UploadPage />);
      expect(screen.getByText("Upload Invoices")).toBeInTheDocument();
    });

    it("renders drop zone with descriptive text", () => {
      render(<UploadPage />);
      expect(
        screen.getByText("Drop your invoice files here")
      ).toBeInTheDocument();
    });

    it("renders supported formats text", () => {
      render(<UploadPage />);
      expect(
        screen.getByText("Supports PDF and image files (PNG, JPG)")
      ).toBeInTheDocument();
    });

    it("renders Browse Files button", () => {
      render(<UploadPage />);
      expect(
        screen.getByRole("button", { name: /browse files/i })
      ).toBeInTheDocument();
    });

    it("has a hidden file input accepting .pdf, .png, .jpg", () => {
      const { container } = render(<UploadPage />);
      const fileInput = container.querySelector(
        "input[type='file']"
      ) as HTMLInputElement;
      expect(fileInput).toBeTruthy();
      expect(fileInput.accept).toBe(".pdf,.png,.jpg,.jpeg");
    });

    it("renders an upload icon (Lucide Upload)", () => {
      const { container } = render(<UploadPage />);
      // Lucide icons render as <svg> elements
      const dropZone = container.querySelector("[data-testid='drop-zone']");
      expect(dropZone).toBeTruthy();
      const svg = dropZone?.querySelector("svg");
      expect(svg).toBeTruthy();
    });

    it("opens file dialog when Browse Files button is clicked", () => {
      const { container } = render(<UploadPage />);
      const fileInput = container.querySelector(
        "input[type='file']"
      ) as HTMLInputElement;
      const clickSpy = vi.spyOn(fileInput, "click");

      const browseButton = screen.getByRole("button", {
        name: /browse files/i,
      });
      fireEvent.click(browseButton);

      expect(clickSpy).toHaveBeenCalled();
    });

    it("applies dashed border styling to drop zone", () => {
      const { container } = render(<UploadPage />);
      const dropZone = container.querySelector("[data-testid='drop-zone']");
      expect(dropZone).toBeTruthy();
      expect(dropZone).toHaveClass("border-dashed");
      expect(dropZone).toHaveClass("border-2");
    });
  });

  describe("drag and drop behavior", () => {
    it("highlights drop zone on dragover", () => {
      const { container } = render(<UploadPage />);
      const dropZone = container.querySelector(
        "[data-testid='drop-zone']"
      ) as HTMLElement;

      fireEvent.dragOver(dropZone, {
        dataTransfer: { types: ["Files"] },
      });

      expect(dropZone).toHaveAttribute("data-dragging", "true");
    });

    it("removes highlight on dragleave", () => {
      const { container } = render(<UploadPage />);
      const dropZone = container.querySelector(
        "[data-testid='drop-zone']"
      ) as HTMLElement;

      fireEvent.dragOver(dropZone, {
        dataTransfer: { types: ["Files"] },
      });
      fireEvent.dragLeave(dropZone);

      expect(dropZone).toHaveAttribute("data-dragging", "false");
    });
  });

  describe("file validation", () => {
    it("rejects files over 50MB", async () => {
      const { container } = render(<UploadPage />);
      const fileInput = container.querySelector(
        "input[type='file']"
      ) as HTMLInputElement;

      const largeFile = new File(["x".repeat(100)], "big.pdf", {
        type: "application/pdf",
      });
      Object.defineProperty(largeFile, "size", {
        value: 51 * 1024 * 1024,
      });

      fireEvent.change(fileInput, { target: { files: [largeFile] } });

      await waitFor(() => {
        expect(
          screen.getByText(/exceeds the 50MB limit/i)
        ).toBeInTheDocument();
      });
    });

    it("rejects unsupported file types", async () => {
      const { container } = render(<UploadPage />);
      const fileInput = container.querySelector(
        "input[type='file']"
      ) as HTMLInputElement;

      const txtFile = new File(["hello"], "test.txt", {
        type: "text/plain",
      });

      fireEvent.change(fileInput, { target: { files: [txtFile] } });

      await waitFor(() => {
        expect(
          screen.getByText(/unsupported file type/i)
        ).toBeInTheDocument();
      });
    });

    it("accepts valid PDF files", async () => {
      const { container } = render(<UploadPage />);
      const fileInput = container.querySelector(
        "input[type='file']"
      ) as HTMLInputElement;

      const pdfFile = new File(["pdf content"], "invoice.pdf", {
        type: "application/pdf",
      });
      Object.defineProperty(pdfFile, "size", { value: 1024 * 1024 });

      fireEvent.change(fileInput, { target: { files: [pdfFile] } });

      await waitFor(() => {
        expect(screen.getByText("invoice.pdf")).toBeInTheDocument();
      });
    });
  });

  describe("file upload progress cards", () => {
    it("shows file card after selecting a valid file", async () => {
      const { container } = render(<UploadPage />);
      const fileInput = container.querySelector(
        "input[type='file']"
      ) as HTMLInputElement;

      const pdfFile = new File(["pdf content"], "invoice.pdf", {
        type: "application/pdf",
      });
      Object.defineProperty(pdfFile, "size", { value: 2 * 1024 * 1024 });

      fireEvent.change(fileInput, { target: { files: [pdfFile] } });

      await waitFor(() => {
        expect(screen.getByText("invoice.pdf")).toBeInTheDocument();
        expect(screen.getByText("2.00 MB")).toBeInTheDocument();
      });
    });

    it("shows remove button on file cards", async () => {
      const { container } = render(<UploadPage />);
      const fileInput = container.querySelector(
        "input[type='file']"
      ) as HTMLInputElement;

      const pdfFile = new File(["pdf content"], "invoice.pdf", {
        type: "application/pdf",
      });
      Object.defineProperty(pdfFile, "size", { value: 1024 * 1024 });

      fireEvent.change(fileInput, { target: { files: [pdfFile] } });

      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: /remove invoice\.pdf/i })
        ).toBeInTheDocument();
      });
    });

    it("removes file card when remove button is clicked", async () => {
      const { container } = render(<UploadPage />);
      const fileInput = container.querySelector(
        "input[type='file']"
      ) as HTMLInputElement;

      const pdfFile = new File(["pdf content"], "invoice.pdf", {
        type: "application/pdf",
      });
      Object.defineProperty(pdfFile, "size", { value: 1024 * 1024 });

      fireEvent.change(fileInput, { target: { files: [pdfFile] } });

      await waitFor(() => {
        expect(screen.getByText("invoice.pdf")).toBeInTheDocument();
      });

      const removeButton = screen.getByRole("button", {
        name: /remove invoice\.pdf/i,
      });
      fireEvent.click(removeButton);

      expect(screen.queryByText("invoice.pdf")).not.toBeInTheDocument();
    });
  });

  describe("Email Inbox Integration section", () => {
    it("renders 'Email Inbox Integration' heading", () => {
      render(<UploadPage />);
      expect(
        screen.getByText("Email Inbox Integration")
      ).toBeInTheDocument();
    });

    it("renders subtitle text", () => {
      render(<UploadPage />);
      expect(
        screen.getByText(
          "Automatically ingest invoices sent to your email"
        )
      ).toBeInTheDocument();
    });

    it("renders 'Not Connected' badge", () => {
      render(<UploadPage />);
      expect(screen.getByText("Not Connected")).toBeInTheDocument();
    });

    it("renders disabled Connect Gmail button", () => {
      render(<UploadPage />);
      const gmailButton = screen.getByRole("button", {
        name: /connect gmail/i,
      });
      expect(gmailButton).toBeDisabled();
    });

    it("renders disabled Connect Outlook button", () => {
      render(<UploadPage />);
      const outlookButton = screen.getByRole("button", {
        name: /connect outlook/i,
      });
      expect(outlookButton).toBeDisabled();
    });

    it("renders email permission disclaimer", () => {
      render(<UploadPage />);
      expect(
        screen.getByText(
          "We'll request permission to read invoices from your inbox"
        )
      ).toBeInTheDocument();
    });

    it("shows Coming Soon tooltip text for disabled buttons", () => {
      render(<UploadPage />);
      // Our mocked tooltip renders the text inline
      const tooltips = screen.getAllByRole("tooltip");
      const comingSoonTooltips = tooltips.filter(
        (t) => t.textContent === "Coming Soon"
      );
      expect(comingSoonTooltips.length).toBe(2);
    });
  });
});
