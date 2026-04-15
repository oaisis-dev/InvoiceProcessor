/**
 * Org normalization settings routes — /api/org/normalization-settings
 * Translated from backend/api/src/routes/normalization_settings.py
 */

import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { InvoiceProcessorEnv } from "../types";
import { clerkAuth } from "../middleware";
import { toDict } from "../serialization";
import { stripNulls } from "../utils";

const app = new Hono<InvoiceProcessorEnv>();

app.get("/", clerkAuth, async (c) => {
  const auth = c.get("auth");
  const container = c.get("container");
  const vendorNamePattern = c.req.query("vendor_name_pattern");
  const settings = vendorNamePattern
    ? await container.orgSettingsService.listVendorOverrides(auth.orgId, vendorNamePattern)
    : await container.orgSettingsService.listAll(auth.orgId);
  return c.json(settings.map(toDict));
});

app.get("/defaults", clerkAuth, async (c) => {
  const auth = c.get("auth");
  const container = c.get("container");
  const defaults = await container.orgSettingsService.listOrgDefaults(auth.orgId);
  return c.json(defaults.map(toDict));
});

app.post("/", clerkAuth, async (c) => {
  const auth = c.get("auth");
  const container = c.get("container");
  const body = await c.req.json<Record<string, unknown>>();
  const created = await container.orgSettingsService.create(auth.orgId, stripNulls(body));
  return c.json(toDict(created));
});

app.put("/:settingId", clerkAuth, async (c) => {
  const auth = c.get("auth");
  const container = c.get("container");
  const body = await c.req.json<Record<string, unknown>>();
  const data = stripNulls(body);
  if (Object.keys(data).length === 0) {
    throw new HTTPException(400, { message: "No fields to update" });
  }
  const updated = await container.orgSettingsService.update(auth.orgId, c.req.param("settingId"), data);
  return c.json(toDict(updated));
});

app.delete("/:settingId", clerkAuth, async (c) => {
  const auth = c.get("auth");
  const container = c.get("container");
  await container.orgSettingsService.delete(auth.orgId, c.req.param("settingId"));
  return c.json({ ok: true });
});

export { app as normalizationSettingsRouter };
