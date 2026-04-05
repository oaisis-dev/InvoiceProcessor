import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HomeGreeting, getGreetingForHour } from "./home-greeting";

describe("getGreetingForHour", () => {
  it("returns morning before noon", () => {
    expect(getGreetingForHour(0)).toBe("Good morning");
    expect(getGreetingForHour(6)).toBe("Good morning");
    expect(getGreetingForHour(11)).toBe("Good morning");
  });

  it("returns afternoon from noon through 17", () => {
    expect(getGreetingForHour(12)).toBe("Good afternoon");
    expect(getGreetingForHour(15)).toBe("Good afternoon");
    expect(getGreetingForHour(17)).toBe("Good afternoon");
  });

  it("returns evening from 18 onwards", () => {
    expect(getGreetingForHour(18)).toBe("Good evening");
    expect(getGreetingForHour(22)).toBe("Good evening");
    expect(getGreetingForHour(23)).toBe("Good evening");
  });
});

describe("HomeGreeting", () => {
  it("renders a time-based greeting with the user's first name after mount", () => {
    render(<HomeGreeting firstName="Jeff" />);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toContain("Jeff");
  });

  it("renders without a name when firstName is null", () => {
    render(<HomeGreeting firstName={null} />);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).not.toContain(",");
  });
});
