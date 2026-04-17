/**
 * System config routes — /api/system/* (platform admin only)
 * Translated from backend/api/src/routes/system/config.py
 *
 * CRUD for system_canonical_fields, system_term_mappings, system_categories,
 * system_category_rules, system_normalization_settings.
 */

import { Hono } from "hono";
import type { InvoiceProcessorEnv } from "../../types";
import { adminAuth } from "../../middleware";
import { toDict } from "../../serialization";
import { stripNulls } from "../../utils";

const app = new Hono<InvoiceProcessorEnv>();

// -- Fields -------------------------------------------------------------------

app.get("/fields", adminAuth, async (c) => {
  const fields = await c.get("container").systemConfigService.listFields();
  return c.json(fields.map(toDict));
});

app.post("/fields", adminAuth, async (c) => {
  const body = await c.req.json<Record<string, unknown>>();
  const field = await c.get("container").systemConfigService.createField(stripNulls(body));
  return c.json(toDict(field));
});

app.put("/fields/:fieldId", adminAuth, async (c) => {
  const body = await c.req.json<Record<string, unknown>>();
  const field = await c.get("container").systemConfigService.updateField(c.req.param("fieldId"), stripNulls(body));
  return c.json(toDict(field));
});

// -- Mappings -----------------------------------------------------------------

app.get("/mappings", adminAuth, async (c) => {
  const mappings = await c.get("container").systemConfigService.listMappings();
  return c.json(mappings.map(toDict));
});

app.post("/mappings", adminAuth, async (c) => {
  const body = await c.req.json<Record<string, unknown>>();
  const mapping = await c.get("container").systemConfigService.createMapping(stripNulls(body));
  return c.json(toDict(mapping));
});

app.put("/mappings/:mappingId", adminAuth, async (c) => {
  const body = await c.req.json<Record<string, unknown>>();
  const mapping = await c.get("container").systemConfigService.updateMapping(c.req.param("mappingId"), stripNulls(body));
  return c.json(toDict(mapping));
});

// -- Categories ---------------------------------------------------------------

app.get("/categories", adminAuth, async (c) => {
  const categories = await c.get("container").systemConfigService.listCategories();
  return c.json(categories.map(toDict));
});

app.post("/categories", adminAuth, async (c) => {
  const body = await c.req.json<Record<string, unknown>>();
  const category = await c.get("container").systemConfigService.createCategory(stripNulls(body));
  return c.json(toDict(category));
});

app.put("/categories/:categoryId", adminAuth, async (c) => {
  const body = await c.req.json<Record<string, unknown>>();
  const category = await c.get("container").systemConfigService.updateCategory(c.req.param("categoryId"), stripNulls(body));
  return c.json(toDict(category));
});

// -- Category Rules -----------------------------------------------------------

app.get("/rules", adminAuth, async (c) => {
  const rules = await c.get("container").systemConfigService.listRules();
  return c.json(rules.map(toDict));
});

app.post("/rules", adminAuth, async (c) => {
  const body = await c.req.json<Record<string, unknown>>();
  const rule = await c.get("container").systemConfigService.createRule(stripNulls(body));
  return c.json(toDict(rule));
});

app.put("/rules/:ruleId", adminAuth, async (c) => {
  const body = await c.req.json<Record<string, unknown>>();
  const rule = await c.get("container").systemConfigService.updateRule(c.req.param("ruleId"), stripNulls(body));
  return c.json(toDict(rule));
});

// -- Normalization Settings ---------------------------------------------------

app.get("/settings", adminAuth, async (c) => {
  const settings = await c.get("container").systemConfigService.listSettings();
  return c.json(settings.map(toDict));
});

app.post("/settings", adminAuth, async (c) => {
  const body = await c.req.json<Record<string, unknown>>();
  const setting = await c.get("container").systemConfigService.createSetting(stripNulls(body));
  return c.json(toDict(setting));
});

app.put("/settings/:settingId", adminAuth, async (c) => {
  const body = await c.req.json<Record<string, unknown>>();
  const setting = await c.get("container").systemConfigService.updateSetting(c.req.param("settingId"), stripNulls(body));
  return c.json(toDict(setting));
});

export { app as systemConfigRouter };
