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
 *
 * DEPLOYMENT ROLES (QUEUE_ROLE):
 *   enqueue — HTTP /enqueue API only, no consumer. Deploy where publishers live
 *             (e.g. the VPS: dashboard + api enqueue here).
 *   consume — job consumer only (+ /health). Deploy where the downstream
 *             handlers live (e.g. the workstation runs worker-invoice, so it
 *             consumes invoice_process and POSTs to its LOCAL worker).
 *   both    — enqueue API + consumer (default; single-box / local dev).
 *
 * QUEUE_TASKS (comma list) selects which tasks a consumer processes, e.g.
 *   invoice_process       — workstation (worker-invoice is co-located)
 *   notification_dispatch — VPS (dispatcher is co-located)
 * Default: all tasks. graphile-worker only hands a job to a worker advertising
 * that task_identifier, so a correctly-scoped instance can NEVER steal a job it
 * cannot deliver (which would burn the job's attempts to a permanent failure).
 */

import {
	makeWorkerUtils,
	run,
	type Task,
	type WorkerUtils,
} from "graphile-worker";
import { Hono } from "hono";
import { Client } from "pg";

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
		"DATABASE_URL is required (Supabase session-mode pooler connection string, port 5432)",
	);
}
const WORKER_INVOICE_URL = (
	process.env.WORKER_INVOICE_URL ?? "http://worker-invoice:8080"
).replace(/\/$/, "");
const DISPATCHER_URL = (
	process.env.DISPATCHER_URL ?? "http://dispatcher:8080"
).replace(/\/$/, "");

/** Parse a positive integer env var; fall back on unset/invalid/<=0. */
function intFromEnv(name: string, fallback: number): number {
	const n = Number(process.env[name]);
	return Number.isFinite(n) && n > 0 ? n : fallback;
}
const CONCURRENCY = intFromEnv("QUEUE_CONCURRENCY", 4);
const MAX_ATTEMPTS = intFromEnv("QUEUE_MAX_ATTEMPTS", 8);
const PORT = intFromEnv("PORT", 8080);

const ROLE = (process.env.QUEUE_ROLE ?? "both").toLowerCase();
const VALID_ROLES = ["enqueue", "consume", "both"];
if (!VALID_ROLES.includes(ROLE)) {
	throw new Error(
		`QUEUE_ROLE must be one of ${VALID_ROLES.join(" | ")} (got "${ROLE}")`,
	);
}
const wantsEnqueue = ROLE === "enqueue" || ROLE === "both";
const wantsConsume = ROLE === "consume" || ROLE === "both";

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

// --- task selection (which tasks THIS instance consumes) ---
const ALL_TASKS: Record<string, Task> = { invoice_process, notification_dispatch };
const requestedTasks = (process.env.QUEUE_TASKS ?? "")
	.split(",")
	.map((s) => s.trim())
	.filter(Boolean);
const taskNames =
	requestedTasks.length > 0 ? requestedTasks : Object.keys(ALL_TASKS);
for (const name of taskNames) {
	if (!(name in ALL_TASKS)) {
		throw new Error(
			`Unknown QUEUE_TASKS entry "${name}" (valid: ${Object.keys(ALL_TASKS).join(", ")})`,
		);
	}
}
const taskList: Record<string, Task> = {};
for (const name of taskNames) {
	const t = ALL_TASKS[name];
	if (t) taskList[name] = t;
}

// --- enqueue HTTP API (replaces the Pub/Sub publish call) ---
let utils: WorkerUtils;

const app = new Hono();
app.get("/health", (c) =>
	c.json({ status: "ok", role: ROLE, tasks: wantsConsume ? taskNames : [] }),
);

if (wantsEnqueue) {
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
}

/**
 * Retry a startup step that installs the graphile_worker schema, tolerating the
 * first-boot race where several instances (VPS + workstation) start at the same
 * instant and race `CREATE SCHEMA` against a virgin DB. NB both utils.migrate()
 * AND run() perform this migration, so BOTH must be wrapped. The loser retries;
 * by then the schema exists and the migration no-ops the create and proceeds.
 */
async function retryOnMigrationRace<T>(
	fn: () => Promise<T>,
	step: string,
	attempts = 6,
): Promise<T> {
	for (let i = 1; i <= attempts; i++) {
		try {
			return await fn();
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			const racy =
				/duplicate key|already exists|violates unique|deadlock|nspname|tuple concurrently/i.test(
					msg,
				);
			if (i < attempts && racy) {
				log("warn", "startup.migrate_retry", {
					step,
					attempt: i,
					error: msg.slice(0, 160),
				});
				await new Promise((r) => setTimeout(r, 400 * i));
				continue;
			}
			throw err;
		}
	}
	throw new Error("unreachable");
}

/**
 * Install the graphile_worker schema, serialized across instances by a Postgres
 * session advisory lock. This runs BEFORE any run(), so by the time graphile's
 * own migration (inside run(), on a background connection we can't try/catch)
 * executes CREATE SCHEMA IF NOT EXISTS, the schema already exists and it's a safe
 * no-op — eliminating the first-boot race entirely instead of chasing its async
 * rejection. The advisory lock is held on a dedicated pooled client while a
 * separate client runs migrate(); other instances block on the lock until done.
 */
const GW_MIGRATION_LOCK = 42_424_242;

/**
 * Serialize ALL migration-touching startup — pool init, our migrate(), AND
 * run()'s own internal migration — across instances, using a DEDICATED
 * advisory-lock connection held for the whole startup. Concurrent first-boots
 * against a virgin DB therefore cannot race graphile-worker's schema creation
 * (CREATE SCHEMA / tables / functions): the second instance blocks until the
 * first has fully migrated and started run(), by which point every DDL is a
 * no-op. The lock is released once startup completes; the worker keeps polling
 * afterwards via the returned runner.
 */
async function startup(): Promise<Awaited<ReturnType<typeof run>> | undefined> {
	const lockClient = new Client({ connectionString: DATABASE_URL });
	await lockClient.connect();
	try {
		await lockClient.query("SELECT pg_advisory_lock($1)", [GW_MIGRATION_LOCK]);
		utils = await makeWorkerUtils({ connectionString: DATABASE_URL });
		await utils.migrate();
		if (wantsConsume) {
			return await run({
				connectionString: DATABASE_URL,
				concurrency: CONCURRENCY,
				noHandleSignals: false,
				taskList,
			});
		}
		return undefined;
	} finally {
		try {
			await lockClient.query("SELECT pg_advisory_unlock($1)", [
				GW_MIGRATION_LOCK,
			]);
		} catch {
			// best-effort; the lock also releases when this connection closes
		}
		await lockClient.end();
	}
}

// --- boot ---
async function main(): Promise<void> {
	const runner = await retryOnMigrationRace(startup, "startup");
	log("info", "schema.ready", { role: ROLE });
	if (wantsConsume) {
		log("info", "worker.started", {
			tasks: taskNames,
			concurrency: CONCURRENCY,
		});
	}

	Bun.serve({ fetch: app.fetch, port: PORT, hostname: "0.0.0.0" });
	log("info", "server.started", { port: PORT, role: ROLE, enqueue: wantsEnqueue });

	// consume: resolve on graceful shutdown. enqueue-only: Bun.serve keeps the
	// process alive; block forever so main() doesn't return.
	if (runner) await runner.promise;
	else await new Promise<void>(() => {});
}

main().catch((err) => {
	log("error", "fatal", {
		error: err instanceof Error ? err.message : String(err),
	});
	process.exit(1);
});
