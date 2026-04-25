import { Hono } from "hono";
import { cors } from "hono/cors";
import { requestLogging } from "@invoiceprocessor/shared";
import type { InvoiceProcessorEnv } from "./types";
import { containerMiddleware } from "./container";

// Org routes
import { canonicalFieldsRouter } from "./routes/canonical-fields";
import { termMappingsRouter } from "./routes/term-mappings";
import { categoriesRouter } from "./routes/categories";
import { normalizationSettingsRouter } from "./routes/normalization-settings";
import { recommendationsRouter } from "./routes/recommendations";
import { formatOptionsRouter } from "./routes/format-options";
import { reviewRouter } from "./routes/review";
import { notificationsRouter } from "./routes/notifications";
import { sectionsRouter } from "./routes/sections";

// System routes (platform admin)
import { systemConfigRouter } from "./routes/system/config";
import { systemRecommendationsRouter } from "./routes/system/recommendations";

// Admin routes (platform admin panel)
import { adminsRouter } from "./routes/admin/admins";
import { organizationsRouter } from "./routes/admin/organizations";
import { usersRouter } from "./routes/admin/users";
import { subscriptionsRouter } from "./routes/admin/subscriptions";
import { settingsRouter } from "./routes/admin/settings";
import { statsRouter } from "./routes/admin/stats";
import { contactRequestsRouter } from "./routes/admin/contact-requests";
import { adminNotificationsRouter } from "./routes/admin/notifications";
import { meRouter } from "./routes/admin/me";

// Public routes (no auth)
import { publicContactRouter } from "./routes/public/contact";

const app = new Hono<InvoiceProcessorEnv>();

// Structured request logging with tail sampling
app.use(
  "*",
  requestLogging({
    service: "api",
    p99LatencyMs: 3000,
    sampleRate: 0.05,
  }),
);

// CORS
const allowedOrigins = (process.env.CORS_ORIGINS || "http://localhost:3000,http://localhost:3001")
  .split(",")
  .map((s) => s.trim());

app.use(
  "*",
  cors({
    origin: allowedOrigins,
    allowMethods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "X-User-Id", "X-Org-Id", "X-User-Role", "X-Internal-Key"],
    credentials: true,
  }),
);

// Service container — available to all routes via c.get("container")
app.use("*", containerMiddleware);

// Health check
app.get("/health", (c) => c.json({ status: "ok" }));

// Org routes
app.route("/api/org/fields", canonicalFieldsRouter);
app.route("/api/org/sections", sectionsRouter);
app.route("/api/org/mappings", termMappingsRouter);
app.route("/api/org", categoriesRouter);
app.route("/api/org/normalization-settings", normalizationSettingsRouter);
app.route("/api/org/recommendations", recommendationsRouter);
app.route("/api/format-options", formatOptionsRouter);
app.route("/api/invoices", reviewRouter);
app.route("/api/org", notificationsRouter);

// System routes
app.route("/api/system", systemConfigRouter);
app.route("/api/system/recommendations", systemRecommendationsRouter);

// Admin routes
app.route("/api/admin/me", meRouter);
app.route("/api/admin/admins", adminsRouter);
app.route("/api/admin/organizations", organizationsRouter);
app.route("/api/admin/users", usersRouter);
app.route("/api/admin", subscriptionsRouter);
app.route("/api/admin/settings", settingsRouter);
app.route("/api/admin/stats", statsRouter);
app.route("/api/admin/contact-requests", contactRequestsRouter);
app.route("/api/admin/notifications", adminNotificationsRouter);

// Public routes
app.route("/api/public", publicContactRouter);

app.onError((err, c) => {
  console.error("[api] unhandled error:", err instanceof Error ? err.message : err, err instanceof Error ? err.stack : "");
  return c.json({ error: { message: err instanceof Error ? err.message : "Internal server error" } }, 500);
});

const port = Number(process.env.PORT) || 3003;

Bun.serve({
  fetch: app.fetch,
  port,
});

console.log(JSON.stringify({
  timestamp: new Date().toISOString(),
  level: "info",
  severity: "INFO",
  service: "api",
  message: "server.started",
  port,
}));

export { app };
