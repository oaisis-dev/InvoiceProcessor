/**
 * Phase 0b/5b — OrgCanonicalFieldService.createCustom cross-section uniqueness.
 *
 * The flat `normalized_document.details` storage shape requires field_key to be
 * globally unique per org across header + summary sections. The service enforces
 * this BEFORE the DB partial unique index so the route can return a parseable
 * 409 (Phase 9 idempotent-retry needs `existing_id`) instead of a raw Postgres
 * 23505.
 *
 * Line-item collisions stay allowed (separate JSONB container).
 * Same-section same-field_key → idempotent return-existing.
 */

import { describe, expect, it, mock } from "bun:test";

import type { OrgCanonicalField } from "../../models.js";
import {
  FieldKeyConflictError,
  OrgCanonicalFieldService,
  UnknownSectionError,
} from "../org-canonical-field-service.js";

type FieldRow = Omit<OrgCanonicalField, "created_at" | "updated_at">;

function field(partial: Partial<FieldRow> & Pick<FieldRow, "id" | "section_type" | "field_key">): OrgCanonicalField {
  return {
    org_id: "org-1",
    display_name: partial.field_key,
    value_type_id: "vt-string",
    source_system_field_id: null,
    type_metadata: {},
    is_required: false,
    show_in_review: true,
    show_in_export: true,
    sort_order: 0,
    is_active: true,
    created_at: null,
    updated_at: null,
    ...partial,
  } as OrgCanonicalField;
}

function makeService(opts: {
  existing: OrgCanonicalField[];
  findByKey?: (section: string, key: string) => OrgCanonicalField | null;
  sectionLookup?: (key: string) => { is_active: boolean } | null;
}): {
  service: OrgCanonicalFieldService;
  createdPayloads: Record<string, unknown>[];
} {
  const createdPayloads: Record<string, unknown>[] = [];
  const orgRepo: any = {
    listAll: mock(async () => opts.existing),
    findByKey: mock(async (_orgId: string, section: string, key: string) => {
      if (opts.findByKey) return opts.findByKey(section, key);
      return (
        opts.existing.find(
          (f) =>
            f.section_type === section &&
            f.field_key.toLowerCase() === key.toLowerCase(),
        ) ?? null
      );
    }),
    create: mock(async (data: Record<string, unknown>) => {
      createdPayloads.push(data);
      return field({
        id: `new-${createdPayloads.length}`,
        section_type: data.section_type as string,
        field_key: data.field_key as string,
      });
    }),
    update: mock(async () => ({})),
    delete: mock(async () => {}),
  };
  const sysRepo: any = {
    listActive: mock(async () => []),
    getById: mock(async () => null),
  };

  const sectionSvc: any = opts.sectionLookup
    ? {
        findByKey: mock(async (_orgId: string, key: string) =>
          opts.sectionLookup!(key),
        ),
      }
    : null;

  const service = new OrgCanonicalFieldService(orgRepo, sysRepo, {
    sectionService: sectionSvc,
  });
  return { service, createdPayloads };
}

describe("OrgCanonicalFieldService.createCustom — field_key uniqueness", () => {
  it("creates a brand-new field when no conflicts exist", async () => {
    const { service, createdPayloads } = makeService({ existing: [] });
    const result = await service.createCustom("org-1", {
      section_type: "header",
      field_key: "driver_name",
      display_name: "Driver Name",
      value_type_id: "vt-string",
    });
    expect(result.id).toBe("new-1");
    expect(createdPayloads).toHaveLength(1);
  });

  it("returns the existing row on same-section same-field_key (idempotent retry)", async () => {
    const existing = field({
      id: "existing-1",
      section_type: "header",
      field_key: "driver_name",
    });
    const { service, createdPayloads } = makeService({ existing: [existing] });
    const result = await service.createCustom("org-1", {
      section_type: "header",
      field_key: "driver_name",
      display_name: "Driver Name",
      value_type_id: "vt-string",
    });
    expect(result.id).toBe("existing-1");
    expect(createdPayloads).toHaveLength(0);
  });

  it("treats same field_key with different casing as idempotent in same section", async () => {
    const existing = field({
      id: "existing-1",
      section_type: "header",
      field_key: "driver_name",
    });
    const { service, createdPayloads } = makeService({ existing: [existing] });
    const result = await service.createCustom("org-1", {
      section_type: "header",
      field_key: "DRIVER_NAME",
      display_name: "Driver Name",
      value_type_id: "vt-string",
    });
    // findByKey uses ilike → returns existing regardless of case.
    expect(result.id).toBe("existing-1");
    expect(createdPayloads).toHaveLength(0);
  });

  it("throws FieldKeyConflictError on cross-section collision (header vs summary)", async () => {
    const existing = field({
      id: "existing-hdr",
      section_type: "header",
      field_key: "tax_amount",
    });
    const { service, createdPayloads } = makeService({ existing: [existing] });
    try {
      await service.createCustom("org-1", {
        section_type: "summary",
        field_key: "tax_amount",
        display_name: "Tax",
        value_type_id: "vt-currency",
      });
      throw new Error("expected FieldKeyConflictError");
    } catch (err) {
      expect(err).toBeInstanceOf(FieldKeyConflictError);
      const conflict = err as FieldKeyConflictError;
      expect(conflict.conflictingField.id).toBe("existing-hdr");
      expect(conflict.attemptedSection).toBe("summary");
      expect(conflict.fieldKey).toBe("tax_amount");
    }
    expect(createdPayloads).toHaveLength(0);
  });

  it("allows line_item field_key that collides with a header field_key", async () => {
    // Line-item fields live in a separate JSONB container (line_items[i])
    // so no collision on `normalized_document.details`.
    const existing = field({
      id: "existing-hdr",
      section_type: "summary",
      field_key: "tax_amount",
    });
    const { service, createdPayloads } = makeService({ existing: [existing] });
    const result = await service.createCustom("org-1", {
      section_type: "line_item",
      field_key: "tax_amount",
      display_name: "Per-line Tax",
      value_type_id: "vt-currency",
    });
    expect(result.id).toBe("new-1");
    expect(createdPayloads).toHaveLength(1);
  });

  it("cross-section check is case-insensitive", async () => {
    const existing = field({
      id: "existing-hdr",
      section_type: "header",
      field_key: "tax_amount",
    });
    const { service } = makeService({ existing: [existing] });
    try {
      await service.createCustom("org-1", {
        section_type: "summary",
        field_key: "Tax_Amount",
        display_name: "Tax",
        value_type_id: "vt-currency",
      });
      throw new Error("expected FieldKeyConflictError");
    } catch (err) {
      expect(err).toBeInstanceOf(FieldKeyConflictError);
    }
  });
});

describe("OrgCanonicalFieldService.createCustom — Phase 5c section validation", () => {
  it("accepts a known section when the section service is wired in", async () => {
    const { service, createdPayloads } = makeService({
      existing: [],
      sectionLookup: (key) => (key === "delivery" ? { is_active: true } : null),
    });
    await service.createCustom("org-1", {
      section_type: "delivery",
      field_key: "driver_name",
      display_name: "Driver Name",
      value_type_id: "vt-string",
    });
    expect(createdPayloads).toHaveLength(1);
    expect(createdPayloads[0]!.section_type).toBe("delivery");
  });

  it("throws UnknownSectionError when section_type isn't in org_sections", async () => {
    const { service, createdPayloads } = makeService({
      existing: [],
      sectionLookup: () => null,
    });
    try {
      await service.createCustom("org-1", {
        section_type: "bogus",
        field_key: "x",
        display_name: "X",
        value_type_id: "vt-string",
      });
      throw new Error("expected UnknownSectionError");
    } catch (err) {
      expect(err).toBeInstanceOf(UnknownSectionError);
      expect((err as UnknownSectionError).sectionType).toBe("bogus");
    }
    expect(createdPayloads).toHaveLength(0);
  });

  it("throws UnknownSectionError when the section exists but is inactive (archived)", async () => {
    const { service } = makeService({
      existing: [],
      sectionLookup: (key) =>
        key === "delivery" ? { is_active: false } : null,
    });
    try {
      await service.createCustom("org-1", {
        section_type: "delivery",
        field_key: "driver_name",
        display_name: "Driver Name",
        value_type_id: "vt-string",
      });
      throw new Error("expected UnknownSectionError");
    } catch (err) {
      expect(err).toBeInstanceOf(UnknownSectionError);
    }
  });

  it("skips section validation when no section service is wired (legacy path)", async () => {
    // Without sectionLookup, makeService constructs the field service with
    // sectionService: null, so any section_type value passes through.
    const { service, createdPayloads } = makeService({ existing: [] });
    await service.createCustom("org-1", {
      section_type: "arbitrary_section",
      field_key: "x",
      display_name: "X",
      value_type_id: "vt-string",
    });
    expect(createdPayloads).toHaveLength(1);
  });
});
