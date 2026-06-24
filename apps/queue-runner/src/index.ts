/**
 * Queue runner — Postgres-backed replacement for GCP Pub/Sub.
 *
 * This is the ONLY service that talks to graphile-worker / the Postgres queue.
 * Everything else stays HTTP-only:
 *
 *   Enqueue (replaces "publish to a Pub/Sub topic"):
 *     POST /enqueue/invoice       { invoice_id, org_id, attempt, source }
 *     POST /enqueue/notification  { activity_event_id }
 *
 *   Execute (replaces the "Pub/Sub push subscription"):
 *     task invoice_process       -> POST {WORKER_INVOICE_URL}/process
 *     task notification_dispatch -> POST {DISPATCHER_URL}/dispatch
 *
 * Each task rebuilds the SAME base64 push envelope the existing /process and
 * /dispatch handlers already parse, so those handlers are unchanged. A task
 * throws only when the downstream returns 5xx (the handlers' "retryable"
 * signal) — graphile-worker then retries with exponential backoff, mirroring
 * Pub/Sub. A 2xx (including the handlers' 200-on-permanent-failure) acks the job.
 */

import {
	makeWorkerUtils,
	run,
	type Task,
	type WorkerUtils,
} from "graphile-worker";
import { Hono } from "hono";

// --- tiny structured JSON logger (keeps this service dependency-light) ---
type Fields = Record<string, unknown>;
const log = (level: string, event: string, fields: Fields = {}): void => {
	console.log(
		JSON.stringify({ level, service: "queue-runner", event, ...fields }),
	);
};

// --- config ---
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
	throw new Error(
		"DATABASE_URL is required (Supabase direct/session connection string, port 5432)",
	);
}
const WORKER_INVOICE_URL = (
	process.env.WORKER_INVOICE_URL ?? "http://worker-invoice:8080"
).replace(/\/$/, "");
const DISPATCHER_URL = (
	process.env.DISPATCHER_URL ?? "http://dispatcher:8080"
).replace(/\/$/, "");
const CONCURRENCY = Number(process.env.QUEUE_CONCURRENCY) || 4;
const MAX_ATTEMPTS = Number(process.env.QUEUE_MAX_ATTEMPTS) || 8;
const PORT = Number(process.env.PORT) || 8080;

// --- envelope + delivery shared by both tasks ---
function pushEnvelope(payload: unknown): object {
	const data = Buffer.from(JSON.stringify(payload)).toString("base64");
	return {
		message: {
			data,
			messageId: "graphile",
			publishTime: new Date().toISOString(),
		},
		subscription: "queue-runner",
	};
}

/** POST the push envelope to a handler. Throw on 5xx so graphile-worker retries. */
async function deliver(url: string, payload: unknown): Promise<void> {
	const res = await fetch(url, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(pushEnvelope(payload)),
	});
	if (res.status >= 500) {
		const body = await res.text().catch(() => "");
		// Thrown -> graphile-worker retries with exponential backoff (Pub/Sub-like).
		throw new Error(`downstream ${res.status}: ${body.slice(0, 300)}`);
	}
}

// --- tasks ---
const invoice_process: Task = async (payload) => {
	const p = payload as { invoice_id?: string; org_id?: string };
	if (!p?.invoice_id || !p?.org_id) {
		throw new Error("invoice_process: invoice_id and org_id are required");
	}
	await deliver(`${WORKER_INVOICE_URL}/process`, p);
};

const notification_dispatch: Task = async (payload) => {
	const p = payload as { activity_event_id?: string };
	if (!p?.activity_event_id) {
		throw new Error("notification_dispatch: activity_event_id is required");
	}
	await deliver(`${DISPATCHER_URL}/dispatch`, p);
};

// --- enqueue HTTP API (replaces the Pub/Sub publish call) ---
let utils: WorkerUtils;

const app = new Hono();
app.get("/health", (c) => c.json({ status: "ok" }));

app.post("/enqueue/invoice", async (c) => {
	const body = await c.req.json<{
		invoice_id?: string;
		org_id?: string;
		attempt?: number;
		source?: string;
	}>();
	if (!body?.invoice_id || !body?.org_id) {
		return c.json({ error: "invoice_id and org_id are required" }, 400);
	}
	const job = await utils.addJob("invoice_process", body, {
		maxAttempts: MAX_ATTEMPTS,
	});
	log("info", "enqueue.invoice", {
		invoice_id: body.invoice_id,
		org_id: body.org_id,
		job_id: job.id,
	});
	return c.json({ queued: true, job_id: job.id });
});

app.post("/enqueue/notification", async (c) => {
	const body = await c.req.json<{ activity_event_id?: string }>();
	if (!body?.activity_event_id) {
		return c.json({ error: "activity_event_id is required" }, 400);
	}
	const job = await utils.addJob("notification_dispatch", body, {
		maxAttempts: MAX_ATTEMPTS,
	});
	log("info", "enqueue.notification", {
		activity_event_id: body.activity_event_id,
		job_id: job.id,
	});
	return c.json({ queued: true, job_id: job.id });
});

// --- boot ---
async function main(): Promise<void> {
	// Installs/updates the graphile_worker schema on first connect.
	utils = await makeWorkerUtils({ connectionString: DATABASE_URL });
	await utils.migrate();
	log("info", "schema.migrated", {});

	const runner = await run({
		connectionString: DATABASE_URL,
		concurrency: CONCURRENCY,
		noHandleSignals: false,
		taskList: { invoice_process, notification_dispatch },
	});
	log("info", "worker.started", { concurrency: CONCURRENCY });

	Bun.serve({ fetch: app.fetch, port: PORT, hostname: "0.0.0.0" });
	log("info", "server.started", { port: PORT });

	await runner.promise; // resolves when the runner is stopped
}

main().catch((err) => {
	log("error", "fatal", {
		error: err instanceof Error ? err.message : String(err),
	});
	process.exit(1);
});
