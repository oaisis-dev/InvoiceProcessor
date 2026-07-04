/**
 * Queue-runner smoke test — drives the REAL src/index.ts end-to-end.
 *
 * It spawns the actual service as a subprocess (per phase), talks to it over the
 * same HTTP + Postgres surfaces production uses, and asserts the behaviours the
 * Pub/Sub replacement must preserve:
 *
 *   Phase 1 (role=enqueue, deterministic via SQL):
 *     - jobKey debounces a duplicate enqueue of the same invoice -> ONE job row.
 *     - invoice / notification enqueues land as the right task_identifier.
 *
 *   Phase 2 (role=both, delivery + retry + terminal state):
 *     - an enqueued invoice / notification is delivered EXACTLY once and ACKED
 *       (its job row is deleted) — guards the "2xx acks" half of the contract.
 *     - a transient 500 is retried until it succeeds, then acked.
 *     - a persistent 404 (non-2xx) is RETRIED and ends in a terminal failed
 *       state (attempts == max_attempts), not silently acked and not forever.
 *
 *   Phase 3 (role=both, QUEUE_TASKS scoped): the split-machine safety property —
 *     a consumer scoped to invoice_process delivers the invoice but NEVER pulls
 *     the notification_dispatch job (it stays queued), so a mis-scoped instance
 *     can't steal a job it can't deliver.
 *
 *   Phase 4 (role=both, tiny QUEUE_DELIVER_TIMEOUT_MS): a downstream that hangs
 *     past the delivery timeout is aborted and RETRIED (the AbortSignal.timeout
 *     path), not left in flight forever.
 *
 *   Phase 5 (role=both): a downstream 302 is treated as a delivery failure and
 *     retried — guards `redirect: "manual"` so a gateway redirect to a 200 login
 *     page can't be silently followed and acked (a "follow" regression would ack
 *     after one delivery).
 *
 * Isolation & safety:
 *   - Requires TEST_DATABASE_URL (NOT DATABASE_URL). Point it at a DISPOSABLE
 *     Postgres — the test DROPs and re-creates a dedicated schema
 *     (GRAPHILE_WORKER_SCHEMA below), so it never touches the real
 *     `graphile_worker` queue even if aimed at a shared database. Still: use a
 *     throwaway DB.
 *   - No TEST_DATABASE_URL => SKIP (exit 0), so CI without a DB stays green.
 *
 * Run: TEST_DATABASE_URL=postgres://... bun run test/smoke.ts
 */

import { Client } from "pg";

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const SCHEMA = "graphile_worker_smoke";
const RUNNER_ENTRY = new URL("../src/index.ts", import.meta.url).pathname;

if (!DATABASE_URL) {
	console.log(
		"SKIP: set TEST_DATABASE_URL (a disposable Postgres) to run the queue-runner smoke test.",
	);
	process.exit(0);
}

// --- tiny assertion harness ---
const results: { name: string; pass: boolean; detail: string }[] = [];
function check(name: string, pass: boolean, detail = ""): void {
	results.push({ name, pass, detail });
	console.log(`  ${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// --- free-port helper (bind :0, read assignment, release) ---
async function getFreePort(): Promise<number> {
	const srv = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch: () => new Response("ok"),
	});
	const p = srv.port;
	await srv.stop(true);
	if (!p) throw new Error("could not allocate a free port");
	return p;
}

// --- forward a subprocess stream to our stderr, line-prefixed (for debugging) ---
function forward(stream: ReadableStream<Uint8Array> | undefined, prefix: string): void {
	if (!stream) return;
	(async () => {
		const reader = stream.getReader();
		const dec = new TextDecoder();
		let buf = "";
		try {
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				buf += dec.decode(value, { stream: true });
				const lines = buf.split("\n");
				buf = lines.pop() ?? "";
				for (const l of lines) if (l.trim()) console.error(`${prefix} ${l}`);
			}
		} catch {
			// stream closed on shutdown — ignore
		}
	})();
}

type Runner = { kill: () => Promise<void>; port: number };

async function spawnRunner(
	label: string,
	env: Record<string, string>,
): Promise<Runner> {
	const port = await getFreePort();
	const proc = Bun.spawn({
		cmd: ["bun", "run", RUNNER_ENTRY],
		env: {
			...process.env,
			DATABASE_URL,
			GRAPHILE_WORKER_SCHEMA: SCHEMA,
			PORT: String(port),
			...env,
		},
		stdout: "pipe",
		stderr: "pipe",
	});
	forward(proc.stdout, `[${label}:out]`);
	forward(proc.stderr, `[${label}:err]`);
	const kill = async () => {
		proc.kill();
		await proc.exited;
	};

	// wait for /health — kill the subprocess if it never comes up (no leak).
	try {
		const deadline = Date.now() + 30_000;
		for (;;) {
			if (Date.now() > deadline) {
				throw new Error(`${label}: runner did not become healthy on :${port}`);
			}
			try {
				const res = await fetch(`http://127.0.0.1:${port}/health`);
				if (res.ok) break;
			} catch {
				// not up yet
			}
			await sleep(300);
		}
	} catch (err) {
		await kill().catch(() => {});
		throw err;
	}
	return { port, kill };
}

async function enqueue(port: number, path: string, body: unknown): Promise<void> {
	const res = await fetch(`http://127.0.0.1:${port}/enqueue/${path}`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
	if (!res.ok) {
		throw new Error(`enqueue ${path} failed: ${res.status} ${await res.text()}`);
	}
}

// --- stub downstream (fake worker /process + dispatcher /dispatch) ---
type Rec = { path: string; invoice_id?: string; activity_event_id?: string; status: number };
function startStub() {
	const received: Rec[] = [];
	const failedOnce = new Set<string>();
	const decode = (env: unknown) => {
		const data = (env as { message?: { data?: string } })?.message?.data ?? "";
		return JSON.parse(Buffer.from(data, "base64").toString("utf-8"));
	};

	const server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		async fetch(req) {
			const url = new URL(req.url);
			if (url.pathname === "/_received") return Response.json(received);
			// Redirect target: a 200 that a `redirect:"follow"` regression would
			// chase into (and then wrongly ACK). Not recorded as a /process
			// delivery, so following it is observable as "acked, delivered once".
			if (url.pathname === "/followed") return new Response("followed", { status: 200 });
			if (
				req.method === "POST" &&
				(url.pathname === "/process" || url.pathname === "/dispatch")
			) {
				const payload = decode(await req.json());
				const id: string | undefined = payload?.invoice_id;
				// redir-*: 302 -> /followed. With redirect:"manual" the runner sees
				// the 302 (non-2xx) and retries; a "follow" regression would chase
				// it to the 200 and silently ack.
				if (url.pathname === "/process" && id?.startsWith("redir-")) {
					received.push({ path: url.pathname, invoice_id: id, status: 302 });
					return new Response(null, {
						status: 302,
						headers: { Location: new URL("/followed", req.url).toString() },
					});
				}
				// hang-*: sleep past the client's delivery timeout so it aborts.
				// Record on ENTRY (the delivery attempt happened); the late 200 is
				// ignored because the client already aborted the request.
				if (url.pathname === "/process" && id?.startsWith("hang-")) {
					received.push({ path: url.pathname, invoice_id: id, status: 0 });
					await sleep(1500);
					return new Response("late", { status: 200 });
				}
				// notfound-*: always 404 -> must be retried (non-2xx), never acked.
				if (url.pathname === "/process" && id?.startsWith("notfound-")) {
					received.push({ path: url.pathname, invoice_id: id, status: 404 });
					return new Response("not found", { status: 404 });
				}
				// retry-*: 500 on first hit, 200 after -> transient retry.
				if (
					url.pathname === "/process" &&
					id?.startsWith("retry-") &&
					!failedOnce.has(id)
				) {
					failedOnce.add(id);
					received.push({ path: url.pathname, invoice_id: id, status: 500 });
					return new Response("transient", { status: 500 });
				}
				received.push({
					path: url.pathname,
					invoice_id: id,
					activity_event_id: payload?.activity_event_id,
					status: 200,
				});
				return new Response("OK", { status: 200 });
			}
			return new Response("not found", { status: 404 });
		},
	});
	return {
		url: `http://127.0.0.1:${server.port}`,
		received,
		stop: () => server.stop(true),
	};
}

// --- SQL helpers against the isolated smoke schema ---
type JobRow = {
	task_identifier: string;
	key: string | null;
	attempts: number;
	max_attempts: number;
	locked_at: Date | null;
};

async function withClient<T>(fn: (c: Client) => Promise<T>): Promise<T> {
	const client = new Client({ connectionString: DATABASE_URL });
	await client.connect();
	try {
		return await fn(client);
	} finally {
		await client.end();
	}
}

async function resetSchema(): Promise<void> {
	await withClient((c) => c.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`));
}

async function jobs(): Promise<JobRow[]> {
	return withClient(async (c) => {
		const { rows } = await c.query(
			`SELECT task_identifier, key, attempts, max_attempts, locked_at
			   FROM ${SCHEMA}.jobs ORDER BY id`,
		);
		return rows as JobRow[];
	});
}

const jobByKey = (rows: JobRow[], key: string): JobRow | undefined =>
	rows.find((j) => j.key === key);

async function waitUntil(
	pred: () => Promise<boolean>,
	timeoutMs: number,
): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (await pred()) return;
		await sleep(500);
	}
}

async function main(): Promise<void> {
	console.log(`\nQueue-runner smoke test (schema: ${SCHEMA})\n`);
	const stub = startStub();
	let runner: Runner | undefined;
	const cnt = (pred: (r: Rec) => boolean) => stub.received.filter(pred).length;

	try {
		// ---------------------------------------------------------------
		// Phase 1 — dedupe + task routing (enqueue-only, checked via SQL)
		// ---------------------------------------------------------------
		await resetSchema();
		console.log("Phase 1: enqueue-only — jobKey dedupe + task routing");
		runner = await spawnRunner("enq", { QUEUE_ROLE: "enqueue" });

		// same invoice twice (sequential) -> must collapse to one job via jobKey
		await enqueue(runner.port, "invoice", { invoice_id: "dup-1", org_id: "o1" });
		await enqueue(runner.port, "invoice", { invoice_id: "dup-1", org_id: "o1" });
		await enqueue(runner.port, "invoice", { invoice_id: "solo-1", org_id: "o1" });
		await enqueue(runner.port, "notification", { activity_event_id: "evt-1" });

		{
			const rows = await jobs();
			const byKey = (k: string) => rows.filter((j) => j.key === k);
			check(
				"duplicate invoice enqueue collapses to one job (jobKey dedupe)",
				byKey("invoice:dup-1").length === 1,
				`rows=${byKey("invoice:dup-1").length}`,
			);
			check(
				"distinct invoice enqueues as invoice_process",
				byKey("invoice:solo-1").length === 1 &&
					byKey("invoice:solo-1")[0]?.task_identifier === "invoice_process",
			);
			check(
				"notification enqueues as notification_dispatch",
				byKey("notification:evt-1").length === 1 &&
					byKey("notification:evt-1")[0]?.task_identifier ===
						"notification_dispatch",
			);
		}

		await runner.kill();
		runner = undefined;

		// ---------------------------------------------------------------
		// Phase 2 — delivery + retry + ack/terminal state (consumer)
		// ---------------------------------------------------------------
		await resetSchema();
		console.log("\nPhase 2: consumer — delivery, retry, ack + terminal state");
		runner = await spawnRunner("both", {
			QUEUE_ROLE: "both",
			QUEUE_CONCURRENCY: "4",
			QUEUE_MAX_ATTEMPTS: "3", // small so the 404 reaches terminal fast
			WORKER_INVOICE_URL: stub.url,
			DISPATCHER_URL: stub.url,
		});

		await enqueue(runner.port, "invoice", { invoice_id: "inv-1", org_id: "o1" });
		await enqueue(runner.port, "invoice", { invoice_id: "retry-9", org_id: "o1" });
		await enqueue(runner.port, "invoice", { invoice_id: "notfound-2", org_id: "o1" });
		await enqueue(runner.port, "notification", { activity_event_id: "evt-2" });

		// terminal when: the three success/transient jobs are ACKED (rows gone)
		// and the persistent 404 has exhausted its attempts.
		await waitUntil(async () => {
			const rows = await jobs();
			const nf = jobByKey(rows, "invoice:notfound-2");
			return (
				!jobByKey(rows, "invoice:inv-1") &&
				!jobByKey(rows, "notification:evt-2") &&
				!jobByKey(rows, "invoice:retry-9") &&
				!!nf &&
				nf.attempts >= nf.max_attempts
			);
		}, 45_000);

		const rows2 = await jobs();
		check(
			"invoice delivered exactly once and acked (job row gone)",
			cnt((r) => r.path === "/process" && r.invoice_id === "inv-1") === 1 &&
				!jobByKey(rows2, "invoice:inv-1"),
			`deliveries=${cnt((r) => r.path === "/process" && r.invoice_id === "inv-1")}`,
		);
		check(
			"notification delivered exactly once and acked (job row gone)",
			cnt((r) => r.path === "/dispatch" && r.activity_event_id === "evt-2") === 1 &&
				!jobByKey(rows2, "notification:evt-2"),
			`deliveries=${cnt((r) => r.path === "/dispatch" && r.activity_event_id === "evt-2")}`,
		);
		check(
			"transient 500 is retried exactly once then acked",
			cnt((r) => r.path === "/process" && r.invoice_id === "retry-9") === 2 &&
				!jobByKey(rows2, "invoice:retry-9"),
			`deliveries=${cnt((r) => r.path === "/process" && r.invoice_id === "retry-9")}`,
		);
		{
			const nf = jobByKey(rows2, "invoice:notfound-2");
			check(
				"persistent 404 is retried to a terminal failed state (attempts==max), not acked",
				cnt((r) => r.path === "/process" && r.invoice_id === "notfound-2") === 3 &&
					!!nf &&
					nf.attempts === nf.max_attempts &&
					nf.locked_at === null,
				`deliveries=${cnt((r) => r.path === "/process" && r.invoice_id === "notfound-2")} attempts=${nf?.attempts}/${nf?.max_attempts}`,
			);
		}

		await runner.kill();
		runner = undefined;

		// ---------------------------------------------------------------
		// Phase 3 — QUEUE_TASKS role scoping (split-machine safety)
		// ---------------------------------------------------------------
		await resetSchema();
		console.log("\nPhase 3: role scoping — scoped consumer never steals the other task");
		runner = await spawnRunner("scoped", {
			QUEUE_ROLE: "both",
			QUEUE_TASKS: "invoice_process", // consumes ONLY invoice_process
			QUEUE_MAX_ATTEMPTS: "3",
			WORKER_INVOICE_URL: stub.url,
			DISPATCHER_URL: stub.url,
		});

		await enqueue(runner.port, "invoice", { invoice_id: "scope-inv-1", org_id: "o1" });
		await enqueue(runner.port, "notification", { activity_event_id: "scope-evt-1" });

		// wait for the invoice to be delivered + acked, then settle so we're sure
		// the notification was NOT picked up.
		await waitUntil(async () => {
			const rows = await jobs();
			return (
				cnt((r) => r.path === "/process" && r.invoice_id === "scope-inv-1") >= 1 &&
				!jobByKey(rows, "invoice:scope-inv-1")
			);
		}, 30_000);
		await sleep(3_000);

		{
			const rows = await jobs();
			const nf = jobByKey(rows, "notification:scope-evt-1");
			check(
				"scoped consumer delivers its own task (invoice_process)",
				cnt((r) => r.path === "/process" && r.invoice_id === "scope-inv-1") === 1,
			);
			check(
				"scoped consumer NEVER pulls the unscoped task (notification stays queued, unlocked, 0 attempts)",
				cnt((r) => r.path === "/dispatch" && r.activity_event_id === "scope-evt-1") ===
					0 &&
					!!nf &&
					nf.locked_at === null &&
					nf.attempts === 0,
				`dispatched=${cnt((r) => r.path === "/dispatch" && r.activity_event_id === "scope-evt-1")} queued=${!!nf}`,
			);
		}

		await runner.kill();
		runner = undefined;

		// ---------------------------------------------------------------
		// Phase 4 — delivery timeout (AbortSignal.timeout path)
		// ---------------------------------------------------------------
		await resetSchema();
		console.log("\nPhase 4: delivery timeout — a hung downstream is aborted and retried");
		runner = await spawnRunner("timeout", {
			QUEUE_ROLE: "both",
			QUEUE_DELIVER_TIMEOUT_MS: "500", // downstream hangs 1500ms -> times out
			QUEUE_MAX_ATTEMPTS: "3",
			WORKER_INVOICE_URL: stub.url,
			DISPATCHER_URL: stub.url,
		});

		await enqueue(runner.port, "invoice", { invoice_id: "hang-1", org_id: "o1" });

		// each attempt times out -> retried; wait for the job to exhaust attempts.
		await waitUntil(async () => {
			const rows = await jobs();
			const j = jobByKey(rows, "invoice:hang-1");
			return !!j && j.attempts >= j.max_attempts;
		}, 40_000);

		{
			const rows = await jobs();
			const j = jobByKey(rows, "invoice:hang-1");
			check(
				"hung downstream is aborted by the delivery timeout and retried",
				cnt((r) => r.path === "/process" && r.invoice_id === "hang-1") >= 2,
				`deliveries=${cnt((r) => r.path === "/process" && r.invoice_id === "hang-1")}`,
			);
			check(
				"timed-out delivery reaches terminal failed state (attempts==max)",
				!!j && j.attempts === j.max_attempts,
				`attempts=${j?.attempts}/${j?.max_attempts}`,
			);
		}

		await runner.kill();
		runner = undefined;

		// ---------------------------------------------------------------
		// Phase 5 — gateway redirect is a failure, not an ack (redirect:manual)
		// ---------------------------------------------------------------
		await resetSchema();
		console.log("\nPhase 5: redirect handling — a 3xx is retried, never followed-and-acked");
		runner = await spawnRunner("redir", {
			QUEUE_ROLE: "both",
			QUEUE_MAX_ATTEMPTS: "3",
			WORKER_INVOICE_URL: stub.url,
			DISPATCHER_URL: stub.url,
		});

		await enqueue(runner.port, "invoice", { invoice_id: "redir-1", org_id: "o1" });

		await waitUntil(async () => {
			const rows = await jobs();
			const j = jobByKey(rows, "invoice:redir-1");
			return !!j && j.attempts >= j.max_attempts;
		}, 40_000);

		{
			const rows = await jobs();
			const j = jobByKey(rows, "invoice:redir-1");
			// manual: 302 seen each attempt -> retried -> terminal (job present).
			// A follow-regression would chase to /followed (200) and ack after one
			// /process hit -> deliveries==1 and the job row gone.
			check(
				"gateway 302 is treated as a delivery failure and retried (not followed + acked)",
				cnt((r) => r.path === "/process" && r.invoice_id === "redir-1") >= 2 &&
					!!j &&
					j.attempts === j.max_attempts,
				`deliveries=${cnt((r) => r.path === "/process" && r.invoice_id === "redir-1")} acked=${!j}`,
			);
		}

		await runner.kill();
		runner = undefined;
	} finally {
		if (runner) await runner.kill().catch(() => {});
		stub.stop();
		await resetSchema().catch(() => {});
	}

	const failed = results.filter((r) => !r.pass);
	console.log(
		`\n${results.length - failed.length}/${results.length} checks passed.`,
	);
	if (failed.length > 0) {
		console.log(`FAILED: ${failed.map((f) => f.name).join("; ")}`);
		process.exit(1);
	}
	console.log("Smoke test OK.");
	process.exit(0);
}

main().catch((err) => {
	console.error("smoke test crashed:", err);
	process.exit(1);
});
