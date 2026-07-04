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
 * /dispatch handlers already parse, so those handlers are unchanged. Only a 2xx
 * acks the job. The handlers implement the Pub/Sub push contract: they return
 * 200 to ack — INCLUDING on a permanent failure they don't want retried — and
 * 500 only for a transient/retryable error. A task therefore throws on ANY
 * non-2xx (or a delivery timeout); graphile-worker then retries with exponential
 * backoff, mirroring Pub/Sub. Throwing on the whole non-2xx range (not just 5xx)
 * also means a cutover misconfig — wrong URL, bad auth, or a gateway 4xx — is
 * retried and then surfaces as a visibly-failed job, instead of being silently
 * acked and dropped.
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
	type JobHelpers,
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
const MAX_ATTEMPTS = intFromEnv("QUEUE_MAX_ATTEMPTS", 12);
const PORT = intFromEnv("PORT", 8080);
// Upper bound on a single delivery. A consumed job holds the graphile-worker
// lock for the whole downstream call; invoice_process can run a multi-minute
// OCR pipeline, so this is generous (15m) but still bounds a hung or asleep
// downstream so the job fails and retries instead of stranding forever.
const DELIVER_TIMEOUT_MS = intFromEnv("QUEUE_DELIVER_TIMEOUT_MS", 900_000);
// How long a graceful shutdown (SIGTERM) waits before aborting in-flight
// deliveries. graphile-worker's own default is 5s, which cancels + retries any
// mid-flight invoice_process (wasting the in-progress OCR run and burning one
// attempt) on every redeploy. We surface it as an explicit env so the drain
// window is a conscious choice. NB: to actually let a long delivery finish on
// redeploy you must ALSO raise the container's stop grace period (Docker/Coolify
// default ~10s) to match — otherwise the container is SIGKILLed first, which is
// worse (the job then sits locked until graphile's lock-reset sweep).
const SHUTDOWN_ABORT_MS = intFromEnv("QUEUE_SHUTDOWN_ABORT_MS", 5_000);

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

/**
 * POST the push envelope to a handler. Only a 2xx acks; ANY non-2xx (or a
 * delivery timeout / shutdown abort) throws so graphile-worker retries with
 * exponential backoff. `signal` combines the job's shutdown signal (so a
 * graceful stop cancels in-flight deliveries) with a hard delivery timeout.
 *
 * `redirect: "manual"` is deliberate: the handlers are POST-only and never
 * redirect, so a 3xx here can only come from a misconfigured gateway in the
 * delivery path (Cloudflare Access / SSO login, HTTP->HTTPS, trailing-slash).
 * With the default "follow", fetch would transparently chase such a redirect to
 * a 200 login page and we'd ACK a job the real handler never ran — the exact
 * silent drop this service guards against. Manual mode surfaces the 3xx as a
 * non-2xx status so `!res.ok` throws and the job retries instead.
 */
async function deliver(
	url: string,
	payload: unknown,
	signal: AbortSignal,
): Promise<void> {
	let res: Response;
	try {
		res = await fetch(url, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(pushEnvelope(payload)),
			redirect: "manual",
			signal,
		});
	} catch (err) {
		// AbortSignal.timeout -> TimeoutError; graceful shutdown -> AbortError.
		// Both (and any network error) throw so the job is retried, not acked.
		if (err instanceof Error && err.name === "TimeoutError") {
			throw new Error(
				`downstream ${url} timed out after ${DELIVER_TIMEOUT_MS}ms`,
			);
		}
		throw err;
	}
	if (!res.ok) {
		const body = await res.text().catch(() => "");
		// Thrown -> graphile-worker retries with exponential backoff (Pub/Sub-like).
		throw new Error(`downstream ${res.status}: ${body.slice(0, 300)}`);
	}
}

/**
 * Combine the job's shutdown signal (experimental, hence possibly undefined in
 * this graphile-worker version) with a hard per-delivery timeout.
 */
function deliverSignal(helpers: JobHelpers): AbortSignal {
	const timeout = AbortSignal.timeout(DELIVER_TIMEOUT_MS);
	return helpers.abortSignal
		? AbortSignal.any([helpers.abortSignal, timeout])
		: timeout;
}

// --- tasks ---
const invoice_process: Task = async (payload, helpers) => {
	const p = payload as { invoice_id?: string; org_id?: string };
	if (!p?.invoice_id || !p?.org_id) {
		throw new Error("invoice_process: invoice_id and org_id are required");
	}
	await deliver(`${WORKER_INVOICE_URL}/process`, p, deliverSignal(helpers));
};

const notification_dispatch: Task = async (payload, helpers) => {
	const p = payload as { activity_event_id?: string };
	if (!p?.activity_event_id) {
		throw new Error("notification_dispatch: activity_event_id is required");
	}
	await deliver(`${DISPATCHER_URL}/dispatch`, p, deliverSignal(helpers));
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
		// jobKey debounces duplicate enqueues of the same invoice. Semantics of
		// the default 'replace' mode (graphile-worker): a repeat publish while
		// the job is still QUEUED replaces that job in place (payload updated,
		// attempts/backoff reset to a fresh run) — one job, not two. If the
		// duplicate lands while the job is already RUNNING, graphile detaches the
		// in-flight row and inserts a second job, so MAX_ATTEMPTS bounds a single
		// un-re-enqueued run rather than total deliveries per invoice_id. In both
		// cases double-PROCESSING is prevented by the pipeline orchestrator's
		// per-invoice lock (packages/invoice), not by jobKey. The only same-key
		// re-enqueuer today is the manual admin "retry" action, for which the
		// attempts reset is the intended fresh-start semantics.
		const job = await utils.addJob("invoice_process", body, {
			jobKey: `invoice:${body.invoice_id}`,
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
		// jobKey debounces duplicate enqueues of the same activity event (same
		// 'replace' semantics as invoice above). Double-DISPATCH is additionally
		// guarded by the dispatcher's CAS claim (apps/dispatcher).
		const job = await utils.addJob("notification_dispatch", body, {
			jobKey: `notification:${body.activity_event_id}`,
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
				gracefulShutdownAbortTimeout: SHUTDOWN_ABORT_MS,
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
