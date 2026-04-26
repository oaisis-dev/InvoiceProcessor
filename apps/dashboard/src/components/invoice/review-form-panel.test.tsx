import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { mockInvoiceWithLineItems } from "../../test/fixtures/invoices";
import type { FieldMappingResponse } from "./configure-fields-sheet";
import { ReviewFormPanel } from "./review-form-panel";

function makeFieldMapping(
  overrides: Partial<FieldMappingResponse> = {},
): FieldMappingResponse {
  return {
    org_fields: [],
    system_fields: [],
    org_mappings: [],
    org_sections: [],
    ...overrides,
  };
}

describe("ReviewFormPanel", () => {
  it("keeps fallback sections visible when field-mapping returns no renderable sections", () => {
    render(
      <ReviewFormPanel
        invoice={mockInvoiceWithLineItems}
        onMetadataChange={vi.fn()}
        onLineItemChange={vi.fn()}
        fieldMapping={makeFieldMapping()}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "Vendor" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Invoice #")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /Line Items/ }),
    ).toBeInTheDocument();
  });

  it("renders dynamic sections when active org sections are available", () => {
    render(
      <ReviewFormPanel
        invoice={mockInvoiceWithLineItems}
        onMetadataChange={vi.fn()}
        onLineItemChange={vi.fn()}
        fieldMapping={makeFieldMapping({
          org_sections: [
            {
              id: "section-1",
              key: "vendor",
              display_name: "Supplier",
              sort_order: 1,
              is_active: true,
              is_system: false,
            },
          ],
          system_fields: [
            {
              id: "field-1",
              section_type: "vendor",
              field_key: "vendor_name",
              display_name: "Supplier Name",
              value_type_id: "text",
              is_active: true,
            },
          ],
        })}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "Supplier" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Supplier Name")).toBeInTheDocument();
    expect(screen.queryByText("Bill Details")).not.toBeInTheDocument();
  });
});
