/**
 * Render tests for ConfigureFieldsSheet — focused on the per-section
 * extras flow (header `details.extra_fields` AND per-line
 * `line_items[i].extra_fields`). The pure helpers are covered in
 * configure-fields-sheet.test.ts; this file mounts the actual component
 * to catch wiring regressions between extractUnboundLabels, the section
 * filter, and the bottom "Unbound in extraction" strip.
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mockInvoiceWithLineItems } from "../../test/fixtures/invoices";
import {
  ConfigureFieldsSheet,
  type FieldMappingResponse,
} from "./configure-fields-sheet";
import { createEmptyPendingConfig } from "./configure-fields-types";
import type { InvoiceWithLineItems } from "@/types/database";

function makeFieldMapping(): FieldMappingResponse {
  return {
    org_fields: [],
    system_fields: [],
    org_mappings: [],
    org_sections: [
      {
        id: "sec-header",
        key: "header",
        display_name: "Header",
        sort_order: 10,
        is_active: true,
        is_system: true,
      },
      {
        id: "sec-line-item",
        key: "line_item",
        display_name: "Line Items",
        sort_order: 30,
        is_active: true,
        is_system: true,
      },
    ],
  };
}

function renderSheet(invoice: InvoiceWithLineItems) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ConfigureFieldsSheet
        invoice={invoice}
        invoiceId={invoice.id}
        open
        onOpenChange={vi.fn()}
        pending={createEmptyPendingConfig()}
        onPendingChange={vi.fn()}
      />
    </QueryClientProvider>,
  );
}

describe("ConfigureFieldsSheet — extras across sections", () => {
  beforeEach(() => {
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify(makeFieldMapping()), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    ) as unknown as typeof globalThis.fetch;
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders both header and per-line extras in the unbound strip with section tagging", async () => {
    const invoice: InvoiceWithLineItems = {
      ...mockInvoiceWithLineItems,
      normalized_document: {
        details: {
          vendor_name: "Acme",
          extra_fields: { "Driver Name": "John D." },
        },
        line_items: [
          {
            description: "Apples",
            extra_fields: { Route: "NTX-17", Lot: "L-9" },
          },
          {
            description: "Oranges",
            extra_fields: { Route: "NTX-22" },
          },
        ],
      } as unknown as InvoiceWithLineItems["normalized_document"],
    };

    renderSheet(invoice);

    // Wait for the React Query fetch to resolve and the sheet body to render.
    const strip = await screen.findByText(/unbound in extraction/i);
    const stripContainer = strip.closest("div")?.parentElement;
    expect(stripContainer).not.toBeNull();

    // Total count: 1 header + 2 line item (Route deduped across rows) = 3.
    expect(
      within(stripContainer as HTMLElement).getByText(/^3 labels$/i),
    ).toBeInTheDocument();

    // Header extra surfaces with no "line item" badge on its row.
    const driverRow = screen.getByText("Driver Name").closest("li");
    expect(driverRow).not.toBeNull();
    expect(
      within(driverRow as HTMLElement).queryByText(/line item/i),
    ).toBeNull();

    // Line item extras surface with the "line item" badge and NO sample
    // value (values vary per row and live on the line item rows themselves).
    const routeRow = screen.getByText("Route").closest("li");
    expect(routeRow).not.toBeNull();
    expect(
      within(routeRow as HTMLElement).getByText(/line item/i),
    ).toBeInTheDocument();
    expect(
      within(routeRow as HTMLElement).queryByText("NTX-17"),
    ).toBeNull();
    expect(
      within(routeRow as HTMLElement).queryByText("NTX-22"),
    ).toBeNull();

    const lotRow = screen.getByText("Lot").closest("li");
    expect(
      within(lotRow as HTMLElement).getByText(/line item/i),
    ).toBeInTheDocument();
    expect(
      within(lotRow as HTMLElement).queryByText("L-9"),
    ).toBeNull();
  });

  it("falls back gracefully when only line item extras exist (no header extras)", async () => {
    const invoice: InvoiceWithLineItems = {
      ...mockInvoiceWithLineItems,
      normalized_document: {
        details: { vendor_name: "Acme" },
        line_items: [
          { description: "X", extra_fields: { Pallet: "P-12" } },
        ],
      } as unknown as InvoiceWithLineItems["normalized_document"],
    };

    renderSheet(invoice);
    await screen.findByText(/unbound in extraction/i);

    expect(screen.getByText("Pallet")).toBeInTheDocument();
    const palletRow = screen.getByText("Pallet").closest("li");
    expect(
      within(palletRow as HTMLElement).getByText(/line item/i),
    ).toBeInTheDocument();
  });
});
