import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

vi.mock("./email-accounts-client", () => ({
  EmailAccountsClient: ({ role }: { role: string }) => (
    <div data-testid="email-accounts-client">role:{role}</div>
  ),
}));

vi.mock("@/components/inbox/inbox-blocklist-settings", () => ({
  InboxBlocklistSettings: () => <div data-testid="blocklist-settings" />,
}));

vi.mock("@/components/ui/section-reveal", () => ({
  SectionReveal: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

import React from "react";
import EmailAccountsPage from "./page";

describe("EmailAccountsPage", () => {
  it("renders the email accounts client", () => {
    render(<EmailAccountsPage />);
    expect(screen.getByTestId("email-accounts-client")).toBeInTheDocument();
  });

  it("renders the blocklist settings", () => {
    render(<EmailAccountsPage />);
    expect(screen.getByTestId("blocklist-settings")).toBeInTheDocument();
  });
});
