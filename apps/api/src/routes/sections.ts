/**
 * Org sections routes — /api/org/sections
 *
 * Phase 5c: per-org canonical-field section registry. Seeded system rows
 * (header / summary / line_item) are listed alongside any operator-created
 * sections. System rows are protected from rename/delete; only is_active
 * flips are allowed on them (reserved for a post-v1 archive UI).
 */

import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import {
  SectionKeyConflictError,
  SystemSectionReadOnlyError,
} from "@invoiceprocessor/shared";
import type { InvoiceProcessorEnv } from "../types";
import { clerkAuth } from "../middleware";
import { toDict } from "../serialization";
import { stripNulls } from "../utils";

const app = new Hono<InvoiceProcessorEnv>();

app.get("/", clerkAuth, async (c) => {
  const auth = c.get("auth");
  const container = c.get("container");
  const sections = await container.orgSectionService.listAll(auth.orgId);
  return c.json(sections.map(toDict));
});

app.post("/", clerkAuth, async (c) => {
  const auth = c.get("auth");
  const container = c.get("container");
  const body = await c.req.json<{
    key: string;
    display_name: string;
    sort_order?: number;
  }>();

  if (!body?.key || !body?.display_name) {
    throw new HTTPException(400, {
      message: "key and display_name are required",
    });
  }

  try {
    const section = await container.orgSectionService.create(auth.orgId, {
      key: body.key,
      display_name: body.display_name,
      sort_order: body.sort_order,
    });
    return c.json(toDict(section));
  } catch (err) {
    if (err instanceof SectionKeyConflictError) {
      return c.json(
        {
          error: "section_key_conflict",
          message: err.message,
          existing_id: err.existing.id,
          existing_display_name: err.existing.display_name,
          key: err.key,
        },
        409,
      );
    }
    throw err;
  }
});

app.put("/:sectionId", clerkAuth, async (c) => {
  const auth = c.get("auth");
  const container = c.get("container");
  const sectionId = c.req.param("sectionId");
  const body = await c.req.json<Record<string, unknown>>();
  const data = stripNulls(body);
  if (Object.keys(data).length === 0) {
    throw new HTTPException(400, { message: "No fields to update" });
  }
  try {
    const section = await container.orgSectionService.update(
      auth.orgId,
      sectionId,
      data,
    );
    return c.json(toDict(section));
  } catch (err) {
    if (err instanceof SystemSectionReadOnlyError) {
      return c.json(
        {
          error: "system_section_read_only",
          message: err.message,
          section_id: err.sectionId,
          section_key: err.sectionKey,
        },
        403,
      );
    }
    throw err;
  }
});

app.delete("/:sectionId", clerkAuth, async (c) => {
  const auth = c.get("auth");
  const container = c.get("container");
  try {
    await container.orgSectionService.delete(
      auth.orgId,
      c.req.param("sectionId"),
    );
    return c.json({ ok: true });
  } catch (err) {
    if (err instanceof SystemSectionReadOnlyError) {
      return c.json(
        {
          error: "system_section_read_only",
          message: err.message,
          section_id: err.sectionId,
          section_key: err.sectionKey,
        },
        403,
      );
    }
    throw err;
  }
});

export { app as sectionsRouter };
