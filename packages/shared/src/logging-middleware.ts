/**
 * Hono middleware for structured request logging with tail sampling.
 *
 * Attaches a child logger (with request_id, method, path) to the Hono
 * context so route handlers can call `c.get("logger").info(...)`.
 *
 * After the response completes it emits a single structured log line with
 * full request dimensions and applies tail-sampling rules to decide whether
 * to keep or drop the log.
 *
 * Tail sampling rules (evaluated in order):
 *   1. Always keep errors   — status >= 500, exceptions, outcome = "error"
 *   2. Always keep slow     — duration_ms > p99LatencyMs threshold
 *   3. Always keep VIP      — user_id in vipUsers set
 *   4. Sample the rest      — keep `sampleRate`% of happy-path requests
 */

import type { Context, MiddlewareHandler } from "hono";
import { createLogger, type Logger, type LogContext } from "./logger.js";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

export interface RequestLoggingOpts {
	/** Service name injected into every log line. */
	service: string;
	/** Threshold in ms — requests slower than this are always kept. Default 3000. */
	p99LatencyMs?: number;
	/** Fraction of happy-path requests to keep (0.0–1.0). Default 0.05 (5%). */
	sampleRate?: number;
	/** User IDs that always get logged. */
	vipUsers?: Set<string>;
	/** Paths to exclude from request logging entirely (e.g. /health). */
	ignorePaths?: Set<string>;
	/** Extra static fields merged into every log line. */
	defaults?: LogContext;
}

// ---------------------------------------------------------------------------
// Hono variable typing
// ---------------------------------------------------------------------------

export type LoggingVariables = {
	logger: Logger;
	request_id: string;
};

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------

export function requestLogging(opts: RequestLoggingOpts): MiddlewareHandler {
	const p99 = opts.p99LatencyMs ?? 3000;
	const rate = opts.sampleRate ?? 0.05;
	const vips = opts.vipUsers ?? new Set<string>();
	const ignore = opts.ignorePaths ?? new Set(["/health", "/healthz", "/ready"]);

	const baseLogger = createLogger({
		service: opts.service,
		defaults: opts.defaults,
	});

	return async (c: Context, next) => {
		const path = c.req.path;

		// Skip noise
		if (ignore.has(path)) {
			await next();
			return;
		}

		const requestId = c.req.header("x-request-id") ?? crypto.randomUUID();
		const method = c.req.method;

		// Child logger scoped to this request
		const logger = baseLogger.child({ request_id: requestId, method, path });
		c.set("logger", logger);
		c.set("request_id", requestId);

		const start = performance.now();
		let error: unknown = null;

		try {
			await next();
		} catch (err) {
			error = err;
			throw err;
		} finally {
			const durationMs = Math.round(performance.now() - start);
			const statusCode = error ? 500 : c.res.status;
			const outcome = deriveOutcome(statusCode);

			// Gather dimensions from headers / auth context
			const userId =
				(c.get("userId") as string | undefined) ??
				c.req.header("x-user-id") ??
				undefined;
			const orgId =
				(c.get("orgId") as string | undefined) ??
				c.req.header("x-org-id") ??
				undefined;

			const dimensions: LogContext = {
				request_id: requestId,
				method,
				path,
				status_code: statusCode,
				duration_ms: durationMs,
				outcome,
				user_id: userId,
				org_id: orgId,
				user_agent: c.req.header("user-agent"),
				content_length: c.req.header("content-length")
					? Number(c.req.header("content-length"))
					: undefined,
				ip: c.req.header("x-forwarded-for") ?? c.req.header("cf-connecting-ip"),
			};

			if (error) {
				dimensions.error = formatError(error);
			}

			// --- Tail sampling ---
			const keep = shouldKeep({
				statusCode,
				durationMs,
				userId,
				p99,
				rate,
				vips,
				hasError: error != null,
			});

			dimensions.sampled = keep;

			if (keep) {
				if (statusCode >= 500 || error) {
					logger.error("request.completed", dimensions);
				} else if (statusCode >= 400) {
					logger.warn("request.completed", dimensions);
				} else {
					logger.info("request.completed", dimensions);
				}
			}
		}
	};
}

// ---------------------------------------------------------------------------
// Tail sampling decision
// ---------------------------------------------------------------------------

interface SampleInput {
	statusCode: number;
	durationMs: number;
	userId: string | undefined;
	p99: number;
	rate: number;
	vips: Set<string>;
	hasError: boolean;
}

function shouldKeep(input: SampleInput): boolean {
	// Rule 1: Always keep errors
	if (input.hasError || input.statusCode >= 500) return true;

	// Rule 2: Always keep slow requests
	if (input.durationMs > input.p99) return true;

	// Rule 3: Always keep VIP users
	if (input.userId && input.vips.has(input.userId)) return true;

	// Rule 4: Random sample the rest
	return Math.random() < input.rate;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function deriveOutcome(status: number): string {
	if (status >= 500) return "error";
	if (status >= 400) return "client_error";
	return "success";
}

function formatError(err: unknown): Record<string, unknown> {
	if (err instanceof Error) {
		return {
			type: err.constructor.name,
			message: err.message,
			stack: err.stack?.split("\n").slice(0, 5).join("\n"),
		};
	}
	return { type: "unknown", message: String(err) };
}
