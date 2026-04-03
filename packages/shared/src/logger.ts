/**
 * Structured JSON logger with high-cardinality fields and tail sampling.
 *
 * Every log line is a single JSON object with consistent top-level keys so
 * Cloud Logging / Datadog / Loki can index them without parsing.
 *
 * Usage:
 *   const log = createLogger({ service: "api" });
 *   log.info("invoice.processed", { invoice_id: "inv_123", org_id: "org_456" });
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type LogLevel = "debug" | "info" | "warn" | "error";

const LOG_LEVEL_SEVERITY: Record<LogLevel, number> = {
	debug: 0,
	info: 1,
	warn: 2,
	error: 3,
};

export interface LogContext {
	/** Unique per-request identifier. */
	request_id?: string;
	/** HTTP method. */
	method?: string;
	/** Request path. */
	path?: string;
	/** Authenticated user id. */
	user_id?: string;
	/** Organization id. */
	org_id?: string;
	/** HTTP status code. */
	status_code?: number;
	/** Request duration in ms. */
	duration_ms?: number;
	/** High-level outcome: "success" | "error" | "client_error". */
	outcome?: string;
	/** Arbitrary key-value pairs for high-cardinality fields. */
	[key: string]: unknown;
}

export interface LogEntry {
	timestamp: string;
	level: LogLevel;
	severity: string;
	service: string;
	message: string;
	[key: string]: unknown;
}

export interface Logger {
	debug(message: string, ctx?: LogContext): void;
	info(message: string, ctx?: LogContext): void;
	warn(message: string, ctx?: LogContext): void;
	error(message: string, ctx?: LogContext): void;
	child(defaults: LogContext): Logger;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function severityLabel(level: LogLevel): string {
	switch (level) {
		case "debug":
			return "DEBUG";
		case "info":
			return "INFO";
		case "warn":
			return "WARNING";
		case "error":
			return "ERROR";
	}
}

// ---------------------------------------------------------------------------
// Logger implementation
// ---------------------------------------------------------------------------

export function createLogger(opts: {
	service: string;
	minLevel?: LogLevel;
	defaults?: LogContext;
}): Logger {
	const minSeverity =
		LOG_LEVEL_SEVERITY[opts.minLevel ?? (process.env.LOG_LEVEL as LogLevel) ?? "info"];
	const defaults = opts.defaults ?? {};

	function write(level: LogLevel, message: string, ctx?: LogContext): void {
		if (LOG_LEVEL_SEVERITY[level] < minSeverity) return;

		const entry: LogEntry = {
			timestamp: new Date().toISOString(),
			level,
			severity: severityLabel(level),
			service: opts.service,
			message,
			...defaults,
			...ctx,
		};

		// Cloud Run / Cloud Logging reads JSON from stdout/stderr
		const line = JSON.stringify(entry);
		if (level === "error" || level === "warn") {
			process.stderr.write(`${line}\n`);
		} else {
			process.stdout.write(`${line}\n`);
		}
	}

	return {
		debug: (msg, ctx) => write("debug", msg, ctx),
		info: (msg, ctx) => write("info", msg, ctx),
		warn: (msg, ctx) => write("warn", msg, ctx),
		error: (msg, ctx) => write("error", msg, ctx),
		child(childDefaults: LogContext): Logger {
			return createLogger({
				service: opts.service,
				minLevel: opts.minLevel,
				defaults: { ...defaults, ...childDefaults },
			});
		},
	};
}
