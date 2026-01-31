import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import SignInPage from "./page";

describe("SignInPage", () => {
  it("renders the brand icon", () => {
    render(<SignInPage />);
    const icon = screen.getByTestId("brand-icon");
    expect(icon).toBeInTheDocument();
  });

  it("renders the heading", () => {
    render(<SignInPage />);
    expect(
      screen.getByRole("heading", { name: "Invoice Intelligence" })
    ).toBeInTheDocument();
  });

  it("renders the subtitle", () => {
    render(<SignInPage />);
    expect(
      screen.getByText(
        "Automate invoice processing. Verify with confidence."
      )
    ).toBeInTheDocument();
  });

  it("renders an email input with correct placeholder", () => {
    render(<SignInPage />);
    const input = screen.getByLabelText("Email");
    expect(input).toBeInTheDocument();
    expect(input).toHaveAttribute("placeholder", "you@restaurant.com");
    expect(input).toHaveAttribute("type", "email");
  });

  it("renders a password input", () => {
    render(<SignInPage />);
    const input = screen.getByLabelText("Password");
    expect(input).toBeInTheDocument();
    expect(input).toHaveAttribute("type", "password");
  });

  it("renders the forgot password link", () => {
    render(<SignInPage />);
    const link = screen.getByRole("link", { name: "Forgot password?" });
    expect(link).toBeInTheDocument();
  });

  it("renders the sign in button", () => {
    render(<SignInPage />);
    const button = screen.getByRole("button", { name: "Sign In" });
    expect(button).toBeInTheDocument();
    expect(button).toHaveAttribute("type", "submit");
  });

  it("renders the OR CONTINUE WITH divider", () => {
    render(<SignInPage />);
    expect(screen.getByText("OR CONTINUE WITH")).toBeInTheDocument();
  });

  it("renders the Google sign in button", () => {
    render(<SignInPage />);
    const button = screen.getByRole("button", {
      name: /Sign in with Google/i,
    });
    expect(button).toBeInTheDocument();
  });

  it("renders the create account link", () => {
    render(<SignInPage />);
    expect(screen.getByText("Don\u2019t have an account?")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Create account" });
    expect(link).toBeInTheDocument();
  });

  it("wraps content in a GlassCard", () => {
    render(<SignInPage />);
    const card = screen.getByTestId("sign-in-card");
    expect(card).toHaveAttribute("data-slot", "glass-card");
  });

  it("has a form element", () => {
    render(<SignInPage />);
    const form = screen.getByTestId("sign-in-form");
    expect(form.tagName).toBe("FORM");
  });
});
