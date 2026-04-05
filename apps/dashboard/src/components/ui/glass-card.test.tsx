import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { GlassCard, GlassCardHeader, GlassCardContent } from "./glass-card";

describe("GlassCard", () => {
  it("renders children", () => {
    render(<GlassCard>Card content</GlassCard>);
    expect(screen.getByText("Card content")).toBeInTheDocument();
  });

  it("applies warm panel classes", () => {
    render(<GlassCard data-testid="card">Content</GlassCard>);
    const card = screen.getByTestId("card");
    expect(card).toHaveAttribute("data-slot", "glass-card");
    expect(card.className).toContain("bg-[var(--dashboard-panel)]");
    expect(card.className).toContain("border-[var(--dashboard-hairline)]/60");
    expect(card.className).toContain("rounded-[var(--radius-lg)]");
  });

  it("merges custom className", () => {
    render(
      <GlassCard data-testid="card" className="mt-4">
        Content
      </GlassCard>
    );
    const card = screen.getByTestId("card");
    expect(card).toHaveClass("mt-4");
  });

  it("forwards ref", () => {
    let ref: HTMLDivElement | null = null;
    render(
      <GlassCard ref={(el) => { ref = el; }}>
        Content
      </GlassCard>
    );
    expect(ref).toBeInstanceOf(HTMLDivElement);
  });

  it("passes through HTML attributes", () => {
    render(
      <GlassCard data-testid="card" aria-label="stats card">
        Content
      </GlassCard>
    );
    expect(screen.getByTestId("card")).toHaveAttribute(
      "aria-label",
      "stats card"
    );
  });
});

describe("GlassCardHeader", () => {
  it("renders children", () => {
    render(<GlassCardHeader>Header</GlassCardHeader>);
    expect(screen.getByText("Header")).toBeInTheDocument();
  });
});

describe("GlassCardContent", () => {
  it("renders children", () => {
    render(<GlassCardContent>Body</GlassCardContent>);
    expect(screen.getByText("Body")).toBeInTheDocument();
  });
});
