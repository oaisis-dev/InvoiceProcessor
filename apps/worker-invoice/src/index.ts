/**
 * Invoice processing worker — Hono application entry point.
 *
 * Translated from backend/worker-invoice-processor/src/main.py
 *
 * Endpoints:
 *   POST /process — Pub/Sub push endpoint (one invoice per request)
 *   GET  /health  — health check for Cloud Run
 */

import {
	createLogger,
	type Logger,
	requestLogging,
} from "@invoiceprocessor/shared";
import { Hono } from "hono";
import { buildPipeline } from "./build-pipeline.js";
import { getConfig } from "./config.js";

// Mirrored from domain/exceptions.py — will move to @invoiceprocessor/shared

export class RetryableError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "RetryableError";
	}
}

export class PermanentError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "PermanentError";
	}
}

const config = getConfig();
const { pipeline } = buildPipeline(config);
const logger = createLogger({ service: "worker-invoice" });

const app = new Hono<{ Variables: { logger: Logger; request_id: string } }>();

// Structured request logging with tail sampling
app.use(
	"*",
	requestLogging({
		service: "worker-invoice",
		p99LatencyMs: 30000, // invoice processing can be slow
		sampleRate: 0.05,
	}),
);

app.get("/health", (c) => {
	return c.json({ status: "ok" });
});

app.post("/process", async (c) => {
	/**
	 * Handle Pub/Sub push messages.
	 *
	 * Pub/Sub delivers messages as HTTP POST with a JSON envelope:
	 * {
	 *   "message": {
	 *     "data": "<base64-encoded JSON>",
	 *     "messageId": "...",
	 *     "publishTime": "..."
	 *   },
	 *   "subscription": "..."
	 * }
	 *
	 * Returns 200 for permanent failures (acks the message).
	 * Returns 500 for transient failures (Pub/Sub retries).
	 */
	const requestId = c.get("request_id") as string | undefined;

	try {
		const body = await c.req.json();
		const message = body.message;
		const messageData: string | undefined = message?.data;

		if (!messageData) {
			logger.warn("process.no_message_data", { request_id: requestId });
			return c.text("No message data", 200);
		}

		const decoded = Buffer.from(messageData, "base64").toString("utf-8");
		const payload = JSON.parse(decoded) as Record<string, unknown>;

		const invoiceId = payload.invoice_id as string | undefined;
		const orgId = payload.org_id as string | undefined;
		const attempt = (payload.attempt as number) ?? 1;

		if (!invoiceId || !orgId) {
			logger.warn("process.invalid_message", {
				request_id: requestId,
				payload_keys: Object.keys(payload),
			});
			return c.text("Invalid message", 200);
		}

		logger.info("process.started", {
			request_id: requestId,
			invoice_id: invoiceId,
			org_id: orgId,
			attempt,
		});

		const start = performance.now();
		await pipeline.process(invoiceId, orgId, attempt);
		const durationMs = Math.round(performance.now() - start);

		logger.info("process.completed", {
			request_id: requestId,
			invoice_id: invoiceId,
			org_id: orgId,
			attempt,
			pipeline_duration_ms: durationMs,
		});

		return c.text("OK", 200);
	} catch (err) {
		if (err instanceof RetryableError) {
			logger.error("process.retryable_error", {
				request_id: requestId,
				error: { type: "RetryableError", message: err.message },
			});
			return c.text(err.message, 500);
		}

		if (err instanceof PermanentError) {
			logger.error("process.permanent_error", {
				request_id: requestId,
				error: { type: "PermanentError", message: err.message },
			});
			return c.text(err.message, 200);
		}

		logger.error("process.unexpected_error", {
			request_id: requestId,
			error: {
				type: err instanceof Error ? err.constructor.name : "unknown",
				message: err instanceof Error ? err.message : String(err),
				stack:
					err instanceof Error
						? err.stack?.split("\n").slice(0, 5).join("\n")
						: undefined,
			},
		});
		return c.text("Internal error", 200);
	}
});

const port = Number(process.env.PORT) || 8080;

Bun.serve({
	fetch: app.fetch,
	port,
	hostname: "0.0.0.0",
});

logger.info("server.started", { port });
