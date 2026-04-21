import { describe, it, expect } from "vitest";
import { formatCell } from "./format-cell";

describe("formatCell — null / undefined / empty", () => {
  it("returns { value: null } for null", () => {
    expect(formatCell(null, "string")).toEqual({ value: null });
  });

  it("returns { value: null } for undefined", () => {
    expect(formatCell(undefined, "string")).toEqual({ value: null });
  });

  it("returns { value: null } for empty string", () => {
    expect(formatCell("", "string")).toEqual({ value: null });
  });
});

describe("formatCell — currency_amount", () => {
  it("passes through a raw number", () => {
    expect(formatCell(1234.56, "currency_amount")).toEqual({
      value: 1234.56,
      numFmt: "$#,##0.00",
    });
  });

  it("parses a string like '$1,234.56'", () => {
    expect(formatCell("$1,234.56", "currency_amount")).toEqual({
      value: 1234.56,
      numFmt: "$#,##0.00",
    });
  });

  it("returns numeric null for unparseable", () => {
    expect(formatCell("not a number", "currency_amount")).toEqual({
      value: null,
      numFmt: "$#,##0.00",
    });
  });
});

describe("formatCell — number", () => {
  it("returns numeric value with number format", () => {
    expect(formatCell(42, "number")).toEqual({
      value: 42,
      numFmt: "#,##0.##",
    });
  });

  it("handles strings with commas", () => {
    expect(formatCell("1,000", "number")).toEqual({
      value: 1000,
      numFmt: "#,##0.##",
    });
  });
});

describe("formatCell — date", () => {
  it("converts YYYY-MM-DD strings to Date", () => {
    const result = formatCell("2026-01-15", "date");
    expect(result.value).toBeInstanceOf(Date);
    expect((result.value as Date).getFullYear()).toBe(2026);
    expect((result.value as Date).getMonth()).toBe(0); // January
    expect((result.value as Date).getDate()).toBe(15);
    expect(result.numFmt).toBe("yyyy-mm-dd");
  });

  it("passes Date objects through", () => {
    const d = new Date(2026, 2, 5);
    const result = formatCell(d, "date");
    expect(result.value).toBe(d);
    expect(result.numFmt).toBe("yyyy-mm-dd");
  });

  it("falls back to sanitized string for unparseable date", () => {
    const result = formatCell("not-a-date", "date");
    expect(result.value).toBe("not-a-date");
    expect(result.numFmt).toBeUndefined();
  });
});

describe("formatCell — text / string / enum", () => {
  it("passes through a plain string", () => {
    expect(formatCell("Acme Corp", "string")).toEqual({ value: "Acme Corp" });
  });

  it("treats enum like string", () => {
    expect(formatCell("paid", "enum")).toEqual({ value: "paid" });
  });

  it("falls back to text for unknown value types", () => {
    expect(formatCell("hello", "totally_made_up_type")).toEqual({
      value: "hello",
    });
  });

  it("coerces non-string values via String()", () => {
    expect(formatCell(42, "string")).toEqual({ value: "42" });
    expect(formatCell(true, "string")).toEqual({ value: "true" });
  });
});

describe("formatCell — boolean", () => {
  it("converts true → 'Yes'", () => {
    expect(formatCell(true, "boolean")).toEqual({ value: "Yes" });
  });

  it("converts false → 'No'", () => {
    expect(formatCell(false, "boolean")).toEqual({ value: "No" });
  });
});

describe("formatCell — formula-injection guard", () => {
  it("prefixes '=1+1' with an apostrophe", () => {
    expect(formatCell("=1+1", "string")).toEqual({ value: "'=1+1" });
  });

  it("prefixes '+cmd|calc' with an apostrophe", () => {
    expect(formatCell("+cmd|calc", "string")).toEqual({ value: "'+cmd|calc" });
  });

  it("prefixes '-2+3' with an apostrophe", () => {
    expect(formatCell("-2+3", "string")).toEqual({ value: "'-2+3" });
  });

  it("prefixes '@SUM(A1:A3)' with an apostrophe", () => {
    expect(formatCell("@SUM(A1:A3)", "string")).toEqual({
      value: "'@SUM(A1:A3)",
    });
  });

  it("detects trigger characters after leading whitespace", () => {
    expect(formatCell("  =danger", "string")).toEqual({ value: "'  =danger" });
  });

  it("leaves normal strings alone", () => {
    expect(formatCell("Hello", "string")).toEqual({ value: "Hello" });
    expect(formatCell("1 Main St", "string")).toEqual({ value: "1 Main St" });
    expect(formatCell("#123", "string")).toEqual({ value: "#123" });
    expect(formatCell("(no)", "string")).toEqual({ value: "(no)" });
  });

  it("does NOT prefix numeric cells even when typed as currency/number", () => {
    // -500 as a currency value must stay a real number, not "'−500".
    expect(formatCell(-500, "currency_amount")).toEqual({
      value: -500,
      numFmt: "$#,##0.00",
    });
    expect(formatCell(-42, "number")).toEqual({
      value: -42,
      numFmt: "#,##0.##",
    });
  });

  it("prefixes an unparseable date fallback that starts with '='", () => {
    expect(formatCell("=trickery", "date")).toEqual({ value: "'=trickery" });
  });
});

describe("formatCell — Phase 10 settings-aware numFmt", () => {
  const US = {
    date_display_format: "MM/DD/YYYY",
    decimal_separator: ".",
    thousands_separator: ",",
  };

  const EU = {
    date_display_format: "DD.MM.YYYY",
    decimal_separator: ",",
    thousands_separator: ".",
  };

  it("applies the US settings to currency and dates", () => {
    const currency = formatCell(1234.5, "currency_amount", {}, US);
    expect(currency.numFmt).toBe('"$"#","##0"."00');

    const date = formatCell("2026-06-15", "date", {}, US);
    expect(date.numFmt).toBe("mm/dd/yyyy");
    expect(date.value).toBeInstanceOf(Date);
  });

  it("applies EU settings to currency and dates", () => {
    const currency = formatCell(1234.5, "currency_amount", {}, EU);
    expect(currency.numFmt).toBe('"$"#"."##0","00');

    const number = formatCell(1234.5, "number", {}, EU);
    expect(number.numFmt).toBe('#"."##0","##');

    const date = formatCell("2026-06-15", "date", {}, EU);
    expect(date.numFmt).toBe("dd.mm.yyyy");
  });

  it("falls back to legacy US numFmts when settings is omitted", () => {
    // Matches the baseline behaviour callers that don't thread settings expect.
    expect(formatCell(1234.5, "currency_amount").numFmt).toBe("$#,##0.00");
    expect(formatCell("2026-06-15", "date").numFmt).toBe("yyyy-mm-dd");
  });
});
