/**
 * Phase 5c — OrgSectionService system-row protection + conflict detection.
 *
 * Verifies:
 *   - create() rejects duplicate keys case-insensitively with SectionKeyConflictError
 *   - update() / delete() on is_system rows throw SystemSectionReadOnlyError
 *   - update() on is_system allows is_active flip (reserved for future archive UX)
 *   - bumpConfigVersion is called on every mutation
 */

import { describe, expect, it, mock } from "bun:test";

import type { OrgSection } from "../../models.js";
import {
  OrgSectionService,
  SectionKeyConflictError,
  SystemSectionReadOnlyError,
} from "../org-section-service.js";

function section(partial: Partial<OrgSection> & Pick<OrgSection, "id" | "key" | "is_system">): OrgSection {
  return {
    org_id: "org-1",
    display_name: partial.key,
    sort_order: 100,
    is_active: true,
    created_at: null,
    updated_at: null,
    ...partial,
  } as OrgSection;
}

function makeService(opts: {
  rows: OrgSection[];
  bump?: (orgId: string) => void | Promise<void>;
}): {
  service: OrgSectionService;
  createdPayloads: Record<string, unknown>[];
  updateCalls: Array<[string, string, Record<string, unknown>]>;
  deleteCalls: Array<[string, string]>;
  bumpedOrgs: string[];
} {
  const createdPayloads: Record<string, unknown>[] = [];
  const updateCalls: Array<[string, string, Record<string, unknown>]> = [];
  const deleteCalls: Array<[string, string]> = [];
  const bumpedOrgs: string[] = [];

  const repo: any = {
    listActive: mock(async (orgId: string) =>
      opts.rows.filter((r) => r.org_id === orgId && r.is_active),
    ),
    listAll: mock(async (orgId: string) =>
      opts.rows.filter((r) => r.org_id === orgId),
    ),
    getById: mock(async (orgId: string, id: string) =>
      opts.rows.find((r) => r.org_id === orgId && r.id === id) ?? null,
    ),
    findByKey: mock(async (orgId: string, key: string) =>
      opts.rows.find(
        (r) => r.org_id === orgId && r.key.toLowerCase() === key.toLowerCase(),
      ) ?? null,
    ),
    create: mock(async (data: Record<string, unknown>) => {
      createdPayloads.push(data);
      return section({
        id: `new-${createdPayloads.length}`,
        key: data.key as string,
        is_system: (data.is_system as boolean) ?? false,
        display_name: data.display_name as string,
      });
    }),
    update: mock(async (orgId: string, id: string, data: Record<string, unknown>) => {
      updateCalls.push([orgId, id, data]);
      const existing = opts.rows.find((r) => r.id === id)!;
      return { ...existing, ...data };
    }),
    delete: mock(async (orgId: string, id: string) => {
      deleteCalls.push([orgId, id]);
    }),
  };

  const bumpSpy = mock(async (orgId: string) => {
    bumpedOrgs.push(orgId);
  });

  const service = new OrgSectionService(repo, {
    bumpConfigVersion: opts.bump ?? bumpSpy,
  });

  return { service, createdPayloads, updateCalls, deleteCalls, bumpedOrgs };
}

describe("OrgSectionService.create", () => {
  it("creates a brand-new custom section", async () => {
    const { service, createdPayloads, bumpedOrgs } = makeService({ rows: [] });
    const result = await service.create("org-1", {
      key: "delivery",
      display_name: "Delivery",
    });
    expect(result.key).toBe("delivery");
    expect(createdPayloads).toHaveLength(1);
    expect(createdPayloads[0]!.is_system).toBe(false);
    expect(bumpedOrgs).toEqual(["org-1"]);
  });

  it("rejects duplicate keys with SectionKeyConflictError (case-insensitive)", async () => {
    const existing = section({ id: "s-1", key: "delivery", is_system: false });
    const { service, createdPayloads, bumpedOrgs } = makeService({ rows: [existing] });
    try {
      await service.create("org-1", {
        key: "DELIVERY",
        display_name: "Delivery",
      });
      throw new Error("expected SectionKeyConflictError");
    } catch (err) {
      expect(err).toBeInstanceOf(SectionKeyConflictError);
      const conflict = err as SectionKeyConflictError;
      expect(conflict.existing.id).toBe("s-1");
    }
    expect(createdPayloads).toHaveLength(0);
    expect(bumpedOrgs).toEqual([]);
  });

  it("rejects duplicate against system rows (header/summary/line_item)", async () => {
    const systemHeader = section({ id: "sys-h", key: "header", is_system: true });
    const { service } = makeService({ rows: [systemHeader] });
    try {
      await service.create("org-1", { key: "Header", display_name: "Header" });
      throw new Error("expected conflict");
    } catch (err) {
      expect(err).toBeInstanceOf(SectionKeyConflictError);
    }
  });

  it("trims whitespace in key and display_name", async () => {
    const { service, createdPayloads } = makeService({ rows: [] });
    await service.create("org-1", {
      key: "  delivery  ",
      display_name: "  Delivery  ",
    });
    expect(createdPayloads[0]!.key).toBe("delivery");
    expect(createdPayloads[0]!.display_name).toBe("Delivery");
  });

  it("rejects empty keys", async () => {
    const { service } = makeService({ rows: [] });
    try {
      await service.create("org-1", { key: "   ", display_name: "x" });
      throw new Error("expected error");
    } catch (err) {
      expect((err as Error).message).toMatch(/empty/i);
    }
  });
});

describe("OrgSectionService.update — system-row protection", () => {
  const systemHeader = section({
    id: "sys-h",
    key: "header",
    is_system: true,
    display_name: "Header",
  });
  const customDelivery = section({
    id: "cust-d",
    key: "delivery",
    is_system: false,
    display_name: "Delivery",
  });

  it("rejects renaming a system row", async () => {
    const { service } = makeService({ rows: [systemHeader] });
    try {
      await service.update("org-1", "sys-h", { display_name: "Rebranded" });
      throw new Error("expected SystemSectionReadOnlyError");
    } catch (err) {
      expect(err).toBeInstanceOf(SystemSectionReadOnlyError);
      expect((err as SystemSectionReadOnlyError).sectionKey).toBe("header");
    }
  });

  it("rejects changing key on a system row", async () => {
    const { service } = makeService({ rows: [systemHeader] });
    try {
      await service.update("org-1", "sys-h", { key: "renamed" });
      throw new Error("expected error");
    } catch (err) {
      expect(err).toBeInstanceOf(SystemSectionReadOnlyError);
    }
  });

  it("allows is_active flip on a system row (reserved for future archive UI)", async () => {
    const { service, updateCalls, bumpedOrgs } = makeService({ rows: [systemHeader] });
    await service.update("org-1", "sys-h", { is_active: false });
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0]![2]).toEqual({ is_active: false });
    expect(bumpedOrgs).toEqual(["org-1"]);
  });

  it("allows full rename on a custom row", async () => {
    const { service, updateCalls } = makeService({ rows: [customDelivery] });
    await service.update("org-1", "cust-d", { display_name: "Delivery Info" });
    expect(updateCalls).toHaveLength(1);
  });
});

describe("OrgSectionService.delete — system-row protection", () => {
  it("rejects delete on a system row", async () => {
    const systemHeader = section({ id: "sys-h", key: "header", is_system: true });
    const { service, deleteCalls } = makeService({ rows: [systemHeader] });
    try {
      await service.delete("org-1", "sys-h");
      throw new Error("expected SystemSectionReadOnlyError");
    } catch (err) {
      expect(err).toBeInstanceOf(SystemSectionReadOnlyError);
    }
    expect(deleteCalls).toHaveLength(0);
  });

  it("deletes a custom row", async () => {
    const custom = section({ id: "cust-d", key: "delivery", is_system: false });
    const { service, deleteCalls, bumpedOrgs } = makeService({ rows: [custom] });
    await service.delete("org-1", "cust-d");
    expect(deleteCalls).toEqual([["org-1", "cust-d"]]);
    expect(bumpedOrgs).toEqual(["org-1"]);
  });

  it("is a no-op for unknown section ids", async () => {
    const { service, deleteCalls, bumpedOrgs } = makeService({ rows: [] });
    await service.delete("org-1", "ghost-id");
    expect(deleteCalls).toHaveLength(0);
    expect(bumpedOrgs).toEqual([]);
  });
});

describe("OrgSectionService.findByKey — used by canonical-field validation", () => {
  it("returns the matching section case-insensitively", async () => {
    const delivery = section({ id: "cust-d", key: "delivery", is_system: false });
    const { service } = makeService({ rows: [delivery] });
    expect((await service.findByKey("org-1", "DELIVERY"))?.id).toBe("cust-d");
    expect((await service.findByKey("org-1", "delivery"))?.id).toBe("cust-d");
  });

  it("returns null for unknown keys", async () => {
    const { service } = makeService({ rows: [] });
    expect(await service.findByKey("org-1", "bogus")).toBeNull();
  });
});
