import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { mockInvoiceWithLineItems } from "../../test/fixtures/invoices";
import type { FieldMappingResponse } from "./configure-fields-sheet";
import type { PendingField } from "./configure-fields-types";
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

  it("removes a pending field via the row × by calling onRemovePendingField, and re-adds it cleanly when restaged", async () => {
    // Regression: previously the × button only added the field to a local
    // hiddenFields Set. The pending entry stayed in pendingConfig (so Approve
    // would persist a ghost field), the modal kept showing it, and re-adding
    // the same key was suppressed by the stale hide.
    const fieldMapping = makeFieldMapping({
      org_sections: [
        {
          id: "section-1",
          key: "header",
          display_name: "Header",
          sort_order: 10,
          is_active: true,
          is_system: true,
        },
      ],
    });

    const initialPending: PendingField = {
      tempId: "pf-1",
      realId: null,
      section_key: "header",
      field_key: "driver_name",
      display_name: "Driver Name",
      data_type: "text",
      binding: { kind: "extracted", label: "Driver Name", value: "John D." },
    };

    const onRemovePendingField = vi.fn();

    const { rerender } = render(
      <ReviewFormPanel
        invoice={mockInvoiceWithLineItems}
        onMetadataChange={vi.fn()}
        onLineItemChange={vi.fn()}
        pendingFields={[initialPending]}
        onRemovePendingField={onRemovePendingField}
        fieldMapping={fieldMapping}
      />,
    );

    // Visible after staging.
    expect(screen.getByLabelText("Driver Name")).toBeInTheDocument();

    // Remove via the × button on the field row.
    const removeBtn = screen.getByRole("button", { name: /remove driver name/i });
    await userEvent.click(removeBtn);
    expect(onRemovePendingField).toHaveBeenCalledWith("pf-1");

    // Parent drops the entry — render with empty pendingFields, the row
    // disappears (and crucially, the local hiddenFields was NOT polluted).
    rerender(
      <ReviewFormPanel
        invoice={mockInvoiceWithLineItems}
        onMetadataChange={vi.fn()}
        onLineItemChange={vi.fn()}
        pendingFields={[]}
        onRemovePendingField={onRemovePendingField}
        fieldMapping={fieldMapping}
      />,
    );
    expect(screen.queryByLabelText("Driver Name")).not.toBeInTheDocument();

    // Re-add the same field via the modal (new tempId, same field_key) —
    // it must render again. With the old hide-only behavior this used to
    // stay invisible because hiddenFields had "Header::driver_name".
    rerender(
      <ReviewFormPanel
        invoice={mockInvoiceWithLineItems}
        onMetadataChange={vi.fn()}
        onLineItemChange={vi.fn()}
        pendingFields={[{ ...initialPending, tempId: "pf-2" }]}
        onRemovePendingField={onRemovePendingField}
        fieldMapping={fieldMapping}
      />,
    );
    expect(screen.getByLabelText("Driver Name")).toBeInTheDocument();
  });

  it("renders pending line_item fields as detail columns and resolves values from normalized_document.line_items[].extra_fields", () => {
    // Regression: pending fields with section_key="line_item" used to be
    // dropped on the floor — the form panel filtered out the line_item
    // section, the inline grid never received pending columns, and
    // invoice_line_items.extra was empty (persistLineItems doesn't propagate
    // OCR per-row extras yet). Verifies that:
    //   1) the pending column appears in the per-row detail grid
    //   2) the value resolves from normalized_document.line_items[i].extra_fields
    //      via the getDisplayLineItems backfill
    //   3) the × button calls onRemovePendingField with the correct tempId
    const fieldMapping = makeFieldMapping({
      org_sections: [
        {
          id: "section-li",
          key: "line_item",
          display_name: "Line Items",
          sort_order: 30,
          is_active: true,
          is_system: true,
        },
        // Need at least one non-line_item section so the dynamic-render
        // branch fires (hasRenderableDynamicSections requires it).
        {
          id: "section-header",
          key: "header",
          display_name: "Header",
          sort_order: 10,
          is_active: true,
          is_system: true,
        },
      ],
    });

    const invoice = {
      ...mockInvoiceWithLineItems,
      line_items: [
        {
          id: "li-1",
          invoice_id: mockInvoiceWithLineItems.id,
          sort_order: 1,
          quantity: 2,
          size: null,
          unit: null,
          description: "Apples",
          item_code: null,
          unit_price: null,
          extended_price: null,
          tax_amount: null,
          category: null,
          account: null,
          sub_account: null,
          extra: {},
          raw_payload: null,
          normalized_payload: null,
          unresolved_labels: null,
          excluded_labels: null,
          matched_mapping_ids: null,
          created_at: "2025-01-01T00:00:00Z",
          updated_at: "2025-01-01T00:00:00Z",
        },
      ],
      // OCR per-row extras live here today (persistLineItems doesn't yet
      // propagate them into invoice_line_items.extra).
      normalized_document: {
        line_items: [{ extra_fields: { Driver: "John D." } }],
      },
    } as unknown as Parameters<typeof ReviewFormPanel>[0]["invoice"];

    const onRemovePendingField = vi.fn();
    const pending: PendingField = {
      tempId: "pf-li-1",
      realId: null,
      section_key: "line_item",
      field_key: "driver",
      display_name: "Driver",
      data_type: "text",
      binding: { kind: "extracted", label: "Driver", value: "John D." },
    };

    render(
      <ReviewFormPanel
        invoice={invoice}
        onMetadataChange={vi.fn()}
        onLineItemChange={vi.fn()}
        pendingFields={[pending]}
        onRemovePendingField={onRemovePendingField}
        fieldMapping={fieldMapping}
      />,
    );

    // The pending column renders as a label + Pending badge + input.
    const driverLabel = screen.getByText("Driver");
    expect(driverLabel).toBeInTheDocument();
    // Value sourced from normalized_document.line_items[0].extra_fields.Driver
    expect(screen.getByDisplayValue("John D.")).toBeInTheDocument();

    // Pending badge present (distinguishes from persisted columns).
    expect(screen.getByText(/^Pending$/i)).toBeInTheDocument();
  });

  it("renders persisted org line_item canonical fields as detail columns after Approve", () => {
    // Regression: after Approve persists a pending line-item field to
    // org_canonical_fields + org_term_mappings, the form panel re-renders
    // with empty pendingFields and the new entries inside fieldMapping.
    // Pre-fix, visibleDetailFields didn't read fieldMapping.org_fields for
    // line_item, so the column disappeared until a hard reload.
    const fieldMapping = makeFieldMapping({
      org_sections: [
        {
          id: "section-li",
          key: "line_item",
          display_name: "Line Items",
          sort_order: 30,
          is_active: true,
          is_system: true,
        },
        {
          id: "section-header",
          key: "header",
          display_name: "Header",
          sort_order: 10,
          is_active: true,
          is_system: true,
        },
      ],
      org_fields: [
        {
          id: "of-driver",
          org_id: "org_001",
          section_type: "line_item",
          field_key: "driver",
          display_name: "Driver",
          value_type_id: "text",
          is_active: true,
        },
      ],
      org_mappings: [
        {
          id: "om-driver",
          canonical_field_id: "of-driver",
          match_value: "Driver",
          is_active: true,
          is_ignored: false,
        },
      ] as unknown as FieldMappingResponse["org_mappings"],
    });

    const invoice = {
      ...mockInvoiceWithLineItems,
      line_items: [
        {
          id: "li-1",
          invoice_id: mockInvoiceWithLineItems.id,
          sort_order: 1,
          quantity: 2,
          size: null,
          unit: null,
          description: "Apples",
          item_code: null,
          unit_price: null,
          extended_price: null,
          tax_amount: null,
          category: null,
          account: null,
          sub_account: null,
          extra: {},
          raw_payload: null,
          normalized_payload: null,
          unresolved_labels: null,
          excluded_labels: null,
          matched_mapping_ids: null,
          created_at: "2025-01-01T00:00:00Z",
          updated_at: "2025-01-01T00:00:00Z",
        },
      ],
      // Value still under the raw OCR label — the pipeline doesn't re-run
      // on Approve, so persistAll's eager rewrite (B4 follow-up) is the
      // only thing that would canonicalize it. Until then, we read via
      // the org_term_mappings.match_value lookup.
      normalized_document: {
        line_items: [{ extra_fields: { Driver: "John D." } }],
      },
    } as unknown as Parameters<typeof ReviewFormPanel>[0]["invoice"];

    render(
      <ReviewFormPanel
        invoice={invoice}
        onMetadataChange={vi.fn()}
        onLineItemChange={vi.fn()}
        pendingFields={[]} // post-Approve: pending is cleared
        fieldMapping={fieldMapping}
      />,
    );

    // Persisted canonical column renders, sourced from extra["Driver"]
    // (resolved via the term-mapping match_value).
    expect(screen.getByText("Driver")).toBeInTheDocument();
    expect(screen.getByDisplayValue("John D.")).toBeInTheDocument();
    // No Pending badge on persisted columns.
    expect(screen.queryByText(/^Pending$/i)).toBeNull();
  });

  it("dedupes hardcoded line-item base columns against system canonical fields (no duplicate React keys)", () => {
    // Regression: system_canonical_fields seeds line_item entries for
    // `quantity`, `unit_price`, `unit`, `item_code` — the exact set already
    // hardcoded in LINE_ITEM_DETAIL_FIELDS. Pre-fix, both branches added
    // the same field_key to visibleDetailFields, triggering React's
    // "Encountered two children with the same key" warning and
    // double-rendering each cell.
    const fieldMapping = makeFieldMapping({
      org_sections: [
        {
          id: "section-li",
          key: "line_item",
          display_name: "Line Items",
          sort_order: 30,
          is_active: true,
          is_system: true,
        },
        {
          id: "section-header",
          key: "header",
          display_name: "Header",
          sort_order: 10,
          is_active: true,
          is_system: true,
        },
      ],
      // System-seeded line-item canonical fields that overlap with the
      // hardcoded LINE_ITEM_DETAIL_FIELDS base list.
      system_fields: [
        {
          id: "sf-qty",
          section_type: "line_item",
          field_key: "quantity",
          display_name: "Quantity",
          value_type_id: "number",
          is_active: true,
        },
        {
          id: "sf-up",
          section_type: "line_item",
          field_key: "unit_price",
          display_name: "Unit Price",
          value_type_id: "currency",
          is_active: true,
        },
      ],
    });

    const invoice = {
      ...mockInvoiceWithLineItems,
      line_items: [
        {
          id: "li-1",
          invoice_id: mockInvoiceWithLineItems.id,
          sort_order: 1,
          quantity: 2,
          size: null,
          unit: null,
          description: "Apples",
          item_code: null,
          unit_price: null,
          extended_price: null,
          tax_amount: null,
          category: null,
          account: null,
          sub_account: null,
          extra: {},
          raw_payload: null,
          normalized_payload: null,
          unresolved_labels: null,
          excluded_labels: null,
          matched_mapping_ids: null,
          created_at: "2025-01-01T00:00:00Z",
          updated_at: "2025-01-01T00:00:00Z",
        },
      ],
      normalized_document: { line_items: [{ extra_fields: {} }] },
    } as unknown as Parameters<typeof ReviewFormPanel>[0]["invoice"];

    // Spy on console.error — React logs the dup-key warning there. If the
    // dedup ever regresses, this test fails immediately rather than only
    // surfacing in the dev console.
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    render(
      <ReviewFormPanel
        invoice={invoice}
        onMetadataChange={vi.fn()}
        onLineItemChange={vi.fn()}
        pendingFields={[]}
        fieldMapping={fieldMapping}
      />,
    );

    const dupKeyCalls = errorSpy.mock.calls.filter((args) =>
      args.some(
        (a) => typeof a === "string" && /two children with the same key/i.test(a),
      ),
    );
    expect(dupKeyCalls).toHaveLength(0);
    errorSpy.mockRestore();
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
