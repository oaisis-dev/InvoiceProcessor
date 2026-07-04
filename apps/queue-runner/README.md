# queue-runner

Postgres-backed replacement for GCP Pub/Sub. It is the **only** service that
touches the queue (via [graphile-worker](https://worker.graphile.org)); every
other app stays HTTP-only.

- **Enqueue** (replaces "publish to a topic"): `POST /enqueue/invoice`,
  `POST /enqueue/notification`.
- **Consume** (replaces the "push subscription"): tasks `invoice_process` and
  `notification_dispatch` POST the same base64 push envelope the existing
  `worker-invoice /process` and `dispatcher /dispatch` handlers already parse —
  so those handlers are unchanged.

See `src/index.ts` for the full contract. Configuration is documented in
`.env.example`.

## Roles (split across machines)

`QUEUE_ROLE` selects what an instance does:

| role      | does                          | deploy where            |
|-----------|-------------------------------|-------------------------|
| `enqueue` | `/enqueue` HTTP API only      | VPS (publishers live here) |
| `consume` | job consumer (+ `/health`)    | workstation (handlers live here) |
| `both`    | enqueue + consume (default)   | single-box / local dev  |

`QUEUE_TASKS` (comma list) scopes which tasks a consumer processes so a
correctly-scoped instance can never pick up a job it cannot deliver.

## Delivery semantics

Only a **2xx acks** a job. The handlers implement the Pub/Sub push contract:
`200` acks (including on a permanent failure they don't want retried), `500`
signals a transient/retryable error. A task therefore throws on **any** non-2xx
or a delivery timeout, and graphile-worker retries with exponential backoff.
Throwing on the whole non-2xx range (not just 5xx) means a cutover misconfig
(wrong URL / bad auth / gateway 4xx) is retried and surfaces as a visibly-failed
job instead of being silently dropped.

`jobKey` debounces duplicate enqueues of the same invoice / activity event.

## Testing

```sh
bun run typecheck

# End-to-end smoke test — spawns the real service and drives it over HTTP + SQL.
# Point TEST_DATABASE_URL at a DISPOSABLE Postgres; the test runs entirely in a
# dedicated `graphile_worker_smoke` schema which it DROPs and re-creates, so it
# never touches the real `graphile_worker` queue. With no TEST_DATABASE_URL it
# SKIPs (exit 0).
TEST_DATABASE_URL=postgres://... bun run test:smoke
```

The smoke test asserts:

- **jobKey dedupe** + correct task routing (enqueue-only, via SQL).
- delivery to `/process` and `/dispatch`, **exactly-once + acked** (job row
  deleted) — the "2xx acks" half of the contract.
- **transient-500** retried once then acked.
- **persistent 404** (non-2xx) retried to a **terminal failed state**
  (`attempts == max_attempts`), not silently acked and not forever.
- **`QUEUE_TASKS` role scoping**: a consumer scoped to `invoice_process` never
  pulls the `notification_dispatch` job (the split-machine safety property).
- **delivery timeout**: a downstream that hangs past `QUEUE_DELIVER_TIMEOUT_MS`
  is aborted and retried.
- **redirect handling**: a gateway `302` is retried, never followed to a `200`
  and silently acked (`redirect: "manual"`).
