/**
 * Org canonical field routes — /api/org/fields
 * Translated from backend/api/src/routes/canonical_fields.py
 */

import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import {
  FieldKeyConflictError,
  UnknownSectionError,
} from "@invoiceprocessor/shared";
import type { InvoiceProcessorEnv } from "../types";
import { clerkAuth } from "../middleware";
import { toDict } from "../serialization";
import { stripNulls } from "../utils";

const app = new Hono<InvoiceProcessorEnv>();

app.get("/", clerkAuth, async (c) => {
  const auth = c.get("auth");
  const container = c.get("container");
  const fields = await container.orgFieldService.listAll(auth.orgId);
  return c.json(fields.map(toDict));
});

app.get("/system", clerkAuth, async (c) => {
  const container = c.get("container");
  const fields = await container.orgFieldService.getSystemFields();
  return c.json(fields.map(toDict));
});

app.post("/", clerkAuth, async (c) => {
  const auth = c.get("auth");
  const container = c.get("container");
  const body = await c.req.json<{
    section_type: string;
    field_key: string;
    display_name: string;
    value_type_id: string;
    type_metadata?: Record<string, unknown> | null;
    is_required?: boolean;
    show_in_review?: boolean;
    show_in_export?: boolean;
    sort_order?: number;
  }>();
  try {
    const field = await container.orgFieldService.createCustom(auth.orgId, body);
    return c.json(toDict(field));
  } catch (err) {
    if (err instanceof FieldKeyConflictError) {
      // Resolvable 409 — Phase 9 retry path can read existing_id from the body.
      return c.json(
        {
          error: "field_key_conflict",
          message: err.message,
          existing_id: err.conflictingField.id,
          existing_section_type: err.conflictingField.section_type,
          attempted_section_type: err.attemptedSection,
          field_key: err.fieldKey,
        },
        409,
      );
    }
    if (err instanceof UnknownSectionError) {
      // Phase 5c: section_type must reference an existing row in org_sections.
      // Frontend's "+ Create new section" affordance should POST /api/org/sections
      // first, then retry this request.
      return c.json(
        {
          error: "unknown_section",
          message: err.message,
          section_type: err.sectionType,
        },
        400,
      );
    }
    throw err;
  }
});

app.post("/ensure", clerkAuth, async (c) => {
  const auth = c.get("auth");
  const container = c.get("container");
  const body = await c.req.json<{ system_field_id: string }>();
  const field = await container.orgFieldService.ensureOrgField(auth.orgId, body.system_field_id);
  return c.json(toDict(field));
});

app.put("/:fieldId", clerkAuth, async (c) => {
  const auth = c.get("auth");
  const container = c.get("container");
  const fieldId = c.req.param("fieldId");
  const body = await c.req.json<Record<string, unknown>>();
  const data = stripNulls(body);
  if (Object.keys(data).length === 0) {
    throw new HTTPException(400, { message: "No fields to update" });
  }
  const field = await container.orgFieldService.update(auth.orgId, fieldId, data);
  return c.json(toDict(field));
});

app.delete("/:fieldId", clerkAuth, async (c) => {
  const auth = c.get("auth");
  const container = c.get("container");
  await container.orgFieldService.delete(auth.orgId, c.req.param("fieldId"));
  return c.json({ ok: true });
});

export { app as canonicalFieldsRouter };
