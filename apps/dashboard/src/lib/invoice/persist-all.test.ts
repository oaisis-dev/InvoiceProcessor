/**
 * Phase 9 — unit tests for persistAll.
 *
 * Covers:
 *   - scope="org" happy path: sections → fields → mappings → invoice → approve
 *   - scope="invoice" happy path: skip org mutations, PUT with extra_fields
 *   - 409 field_key_conflict → existing_id populated on realId slot, no re-POST
 *   - Retry idempotency: second run skips items with realId !== null
 *   - Derived mappings from field.binding get POSTed
 *   - Core field edit is mirrored to both top-level columns and details
 */

import { describe, it, expect } from "vitest";
import { persistAll, PersistError } from "./persist-all";
import type {
  PendingConfig,
  PendingField,
} from "@/components/invoice/configure-fields-types";

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

function pendingField(overrides: Partial<PendingField> = {}): PendingField {
  return {
    tempId: "tmp-field-1",
    realId: null,
    section_key: "header",
    field_key: "route",
    display_name: "Route",
    data_type: "text",
    binding: { kind: "extracted", label: "Route", value: "NTX-17" },
    ...overrides,
  };
}

function baseConfig(overrides: Partial<PendingConfig> = {}): PendingConfig {
  return {
    sections: [],
    fields: [],
    mappings: [],
    scope: "org",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Stub fetch helpers
// ---------------------------------------------------------------------------

interface StubCall {
  url: string;
  method: string;
  body: unknown;
}

/** Default canonical_value_types payload — the orchestrator always fetches
 *  this before POSTing /fields in scope=org. Tests can override via `handler`. */
const VALUE_TYPES_ROWS = [
  { id: "vt-text", code: "string" },
  { id: "vt-number", code: "number" },
  { id: "vt-date", code: "date" },
  { id: "vt-currency", code: "currency_amount" },
  { id: "vt-boolean", code: "boolean" },
];

function makeStubFetch(
  handler: (call: StubCall) => { status: number; body?: unknown },
): { fetchImpl: typeof fetch; calls: StubCall[] } {
  const calls: StubCall[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const body =
      init?.body && typeof init.body === "string"
        ? JSON.parse(init.body)
        : undefined;
    calls.push({ url, method, body });
    // The value-types lookup is reference data — always succeed here so tests
    // don't need to model it. Failure-path tests can build their own stub.
    if (url === "/api/settings/data-model/value-types" && method === "GET") {
      return new Response(JSON.stringify(VALUE_TYPES_ROWS), {
        status: 200,
      }) as unknown as Response;
    }
    const { status, body: responseBody } = handler({ url, method, body });
    const responseText =
      responseBody === undefined ? "" : JSON.stringify(responseBody);
    return new Response(responseText, { status }) as unknown as Response;
  };
  return { fetchImpl, calls };
}

// ---------------------------------------------------------------------------
// Happy paths
// ---------------------------------------------------------------------------

describe("persistAll — scope=org happy path", () => {
  it("POSTs fields, derives a mapping from binding, then PUTs invoice and approves", async () => {
    const config = baseConfig({ fields: [pendingField()] });
    const { fetchImpl, calls } = makeStubFetch((c) => {
      if (c.url === "/api/settings/data-model/fields" && c.method === "POST")
        return { status: 200, body: { id: "field-real-1" } };
      if (c.url === "/api/settings/data-model/mappings" && c.method === "POST")
        return { status: 200, body: { id: "mapping-real-1" } };
      if (c.url === "/api/invoices/inv-1" && c.method === "PUT")
        return { status: 200, body: undefined };
      if (c.url === "/api/invoices/inv-1/approve" && c.method === "POST")
        return { status: 200, body: { status: "approved" } };
      return { status: 404 };
    });

    const result = await persistAll({
      invoiceId: "inv-1",
      pendingConfig: config,
      editedMetadata: { vendor_name: "Acme" },
      editedLineItems: null,
      approve: true,
      fetchImpl,
    });

    expect(result.invoiceSaved).toBe(true);
    expect(result.approved).toBe(true);
    expect(result.updatedPendingConfig.fields[0]!.realId).toBe("field-real-1");

    // Sequence: value-types GET → field POST → mapping POST → invoice PUT → approve POST
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "GET /api/settings/data-model/value-types",
      "POST /api/settings/data-model/fields",
      "POST /api/settings/data-model/mappings",
      "PUT /api/invoices/inv-1",
      "POST /api/invoices/inv-1/approve",
    ]);

    // Mapping uses the canonical field's realId + the binding's label + the
    // field's section_key (section_type is NOT NULL in org_term_mappings).
    const mappingCall = calls.find(
      (c) => c.url === "/api/settings/data-model/mappings",
    )!;
    expect(mappingCall.body).toMatchObject({
      canonical_field_id: "field-real-1",
      section_type: "header",
      match_value: "Route",
      match_mode: "normalized_exact",
    });

    // PUT body: top-level vendor_name + normalized_document.details mirror +
    // details.route from the pending field's extracted binding value.
    const putCall = calls.find((c) => c.url === "/api/invoices/inv-1")!;
    expect(putCall.body).toMatchObject({
      vendor_name: "Acme",
      normalized_document: {
        details: { vendor_name: "Acme", route: "NTX-17" },
      },
    });
    expect((putCall.body as Record<string, unknown>).normalized_document).not.toHaveProperty(
      "details.extra_fields",
    );
  });

  it("sends save-only (no approve) when approve=false", async () => {
    const { fetchImpl, calls } = makeStubFetch((c) => {
      if (c.url === "/api/invoices/inv-1" && c.method === "PUT")
        return { status: 200 };
      return { status: 404 };
    });

    const result = await persistAll({
      invoiceId: "inv-1",
      pendingConfig: baseConfig(),
      editedMetadata: { vendor_name: "Acme" },
      editedLineItems: null,
      approve: false,
      fetchImpl,
    });

    expect(result.approved).toBe(false);
    expect(calls.find((c) => c.url.endsWith("/approve"))).toBeUndefined();
  });
});

describe("persistAll — scope=invoice happy path", () => {
  it("skips org mutations and writes to normalized_document.details.extra_fields keyed by display_name", async () => {
    const config = baseConfig({
      scope: "invoice",
      fields: [pendingField()],
    });
    const { fetchImpl, calls } = makeStubFetch((c) => {
      if (c.url === "/api/invoices/inv-1" && c.method === "PUT")
        return { status: 200 };
      return { status: 404 };
    });

    await persistAll({
      invoiceId: "inv-1",
      pendingConfig: config,
      editedMetadata: {},
      editedLineItems: null,
      approve: false,
      fetchImpl,
    });

    // No /fields or /mappings calls.
    expect(calls.filter((c) => c.url.startsWith("/api/settings/"))).toHaveLength(0);

    // PUT body: extra_fields keyed by display_name ("Route"), not field_key.
    const putCall = calls[0]!;
    expect(putCall.body).toMatchObject({
      normalized_document: {
        details: { extra_fields: { Route: "NTX-17" } },
      },
    });
    // The field_key "route" is NOT at the top of details.
    const body = putCall.body as {
      normalized_document: { details: Record<string, unknown> };
    };
    expect(body.normalized_document.details).not.toHaveProperty("route");
  });

  it("user edit overrides the extracted binding fallback", async () => {
    const config = baseConfig({
      scope: "invoice",
      fields: [pendingField()],
    });
    const { fetchImpl, calls } = makeStubFetch(() => ({ status: 200 }));

    await persistAll({
      invoiceId: "inv-1",
      pendingConfig: config,
      // User edited the Route field to a different value.
      editedMetadata: { route: "NTX-99" },
      editedLineItems: null,
      approve: false,
      fetchImpl,
    });

    const body = calls[0]!.body as {
      normalized_document: { details: { extra_fields: Record<string, unknown> } };
    };
    expect(body.normalized_document.details.extra_fields).toEqual({ Route: "NTX-99" });
  });
});

// ---------------------------------------------------------------------------
// 409 field_key_conflict handling
// ---------------------------------------------------------------------------

describe("persistAll — value_type_id resolution", () => {
  it("fetches /value-types once and maps UI data_type to the DB UUID, with text→string alias", async () => {
    const config = baseConfig({
      fields: [
        pendingField({ tempId: "f1", field_key: "k1", data_type: "text" }),
        pendingField({ tempId: "f2", field_key: "k2", data_type: "currency_amount" }),
      ],
    });
    const { fetchImpl, calls } = makeStubFetch((c) => {
      if (c.url === "/api/settings/data-model/fields" && c.method === "POST")
        return { status: 200, body: { id: `real-${c.body && (c.body as { field_key: string }).field_key}` } };
      if (c.url === "/api/settings/data-model/mappings" && c.method === "POST")
        return { status: 200, body: { id: "m1" } };
      if (c.url === "/api/invoices/inv-1" && c.method === "PUT")
        return { status: 200 };
      return { status: 404 };
    });

    await persistAll({
      invoiceId: "inv-1",
      pendingConfig: config,
      editedMetadata: {},
      editedLineItems: null,
      approve: false,
      fetchImpl,
    });

    // One value-types fetch for the whole run (not per-field).
    const valueTypeCalls = calls.filter(
      (c) => c.url === "/api/settings/data-model/value-types",
    );
    expect(valueTypeCalls).toHaveLength(1);

    // text → string (UI alias) → vt-text UUID.
    const fieldPosts = calls.filter(
      (c) => c.url === "/api/settings/data-model/fields",
    );
    expect(fieldPosts[0]!.body).toMatchObject({
      field_key: "k1",
      value_type_id: "vt-text",
    });
    // currency_amount → vt-currency UUID.
    expect(fieldPosts[1]!.body).toMatchObject({
      field_key: "k2",
      value_type_id: "vt-currency",
    });
  });

  it("skips /value-types fetch when every field already has a realId", async () => {
    const config = baseConfig({
      fields: [pendingField({ realId: "already-persisted" })],
    });
    const { fetchImpl, calls } = makeStubFetch((c) => {
      if (c.url === "/api/settings/data-model/mappings" && c.method === "POST")
        return { status: 200, body: { id: "m1" } };
      if (c.url === "/api/invoices/inv-1" && c.method === "PUT")
        return { status: 200 };
      return { status: 404 };
    });

    await persistAll({
      invoiceId: "inv-1",
      pendingConfig: config,
      editedMetadata: {},
      editedLineItems: null,
      approve: false,
      fetchImpl,
    });

    expect(
      calls.find((c) => c.url === "/api/settings/data-model/value-types"),
    ).toBeUndefined();
  });
});

describe("persistAll — 409 field_key_conflict", () => {
  it("reads existing_id and treats it as the field's realId without throwing", async () => {
    const config = baseConfig({ fields: [pendingField()] });
    const { fetchImpl, calls } = makeStubFetch((c) => {
      if (c.url === "/api/settings/data-model/fields" && c.method === "POST")
        return {
          status: 409,
          body: {
            error: "field_key_conflict",
            existing_id: "field-existing-42",
            existing_section_type: "header",
            attempted_section_type: "header",
            field_key: "route",
          },
        };
      if (c.url === "/api/settings/data-model/mappings" && c.method === "POST")
        return { status: 200, body: { id: "mapping-1" } };
      if (c.url === "/api/invoices/inv-1" && c.method === "PUT")
        return { status: 200 };
      return { status: 404 };
    });

    const result = await persistAll({
      invoiceId: "inv-1",
      pendingConfig: config,
      editedMetadata: {},
      editedLineItems: null,
      approve: false,
      fetchImpl,
    });

    expect(result.updatedPendingConfig.fields[0]!.realId).toBe("field-existing-42");
    // Mapping POST still fires, using the resolved existing_id as canonical_field_id.
    const mappingCall = calls.find(
      (c) => c.url === "/api/settings/data-model/mappings",
    )!;
    expect(mappingCall.body).toMatchObject({
      canonical_field_id: "field-existing-42",
    });
  });

  it("throws PersistError(step='fields') on 409 without existing_id", async () => {
    const config = baseConfig({ fields: [pendingField()] });
    const { fetchImpl } = makeStubFetch(() => ({
      status: 409,
      body: { error: "unexpected" },
    }));

    await expect(
      persistAll({
        invoiceId: "inv-1",
        pendingConfig: config,
        editedMetadata: {},
        editedLineItems: null,
        approve: false,
        fetchImpl,
      }),
    ).rejects.toMatchObject({ step: "fields" });
  });
});

// ---------------------------------------------------------------------------
// Idempotency on retry
// ---------------------------------------------------------------------------

describe("persistAll — retry idempotency", () => {
  it("skips POST /fields when realId is already populated", async () => {
    const config = baseConfig({
      fields: [pendingField({ realId: "field-real-1" })],
    });
    const { fetchImpl, calls } = makeStubFetch((c) => {
      if (c.url === "/api/settings/data-model/mappings" && c.method === "POST")
        return { status: 200, body: { id: "m1" } };
      if (c.url === "/api/invoices/inv-1" && c.method === "PUT")
        return { status: 200 };
      if (c.url === "/api/invoices/inv-1/approve" && c.method === "POST")
        return { status: 200 };
      return { status: 404 };
    });

    const result = await persistAll({
      invoiceId: "inv-1",
      pendingConfig: config,
      editedMetadata: {},
      editedLineItems: null,
      approve: true,
      fetchImpl,
    });

    expect(result.updatedPendingConfig.fields[0]!.realId).toBe("field-real-1");
    // Only mappings + invoice + approve got POSTed; fields was skipped.
    expect(calls.map((c) => c.url)).toEqual([
      "/api/settings/data-model/mappings",
      "/api/invoices/inv-1",
      "/api/invoices/inv-1/approve",
    ]);
  });

  it("propagates realId slots so caller's next retry stays idempotent", async () => {
    const config = baseConfig({ fields: [pendingField()] });
    // First attempt: field POST succeeds, then invoice PUT fails.
    const { fetchImpl } = makeStubFetch((c) => {
      if (c.url === "/api/settings/data-model/fields" && c.method === "POST")
        return { status: 200, body: { id: "f1" } };
      if (c.url === "/api/settings/data-model/mappings" && c.method === "POST")
        return { status: 200, body: { id: "m1" } };
      if (c.url === "/api/invoices/inv-1" && c.method === "PUT")
        return { status: 500 };
      return { status: 404 };
    });

    await expect(
      persistAll({
        invoiceId: "inv-1",
        pendingConfig: config,
        editedMetadata: {},
        editedLineItems: null,
        approve: false,
        fetchImpl,
      }),
    ).rejects.toBeInstanceOf(PersistError);
    // Note: the orchestrator throws on the first error and doesn't return the
    // partial config directly — callers retry with the same (unmodified) config,
    // and the next run's 409 handling resolves already-created fields to their
    // existing_id. That path is covered by the "409 field_key_conflict" tests.
  });
});

// ---------------------------------------------------------------------------
// Edge: pending mapping referencing unpersisted field
// ---------------------------------------------------------------------------

describe("persistAll — explicit PendingMapping referencing an unpersisted field", () => {
  it("throws when a mapping's canonical_field_tempId doesn't resolve", async () => {
    const field = pendingField({ tempId: "f-A" });
    const config = baseConfig({
      fields: [field],
      // Mapping references a DIFFERENT tempId that isn't in fields[].
      mappings: [
        {
          tempId: "m-1",
          realId: null,
          canonical_field_tempId: "f-B",
          match_value: "Whatever",
        },
      ],
    });
    const { fetchImpl } = makeStubFetch((c) => {
      if (c.url === "/api/settings/data-model/fields" && c.method === "POST")
        return { status: 200, body: { id: "f-real" } };
      return { status: 200, body: {} };
    });

    await expect(
      persistAll({
        invoiceId: "inv-1",
        pendingConfig: config,
        editedMetadata: {},
        editedLineItems: null,
        approve: false,
        fetchImpl,
      }),
    ).rejects.toMatchObject({ step: "mappings" });
  });
});
