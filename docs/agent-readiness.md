# Agent-Readiness Audit — InvoiceProcessor

**Date:** 2026-06-20  
**Auditor:** Fresh-agent cold-start (QA Engineer, OAISIS)  
**Reference:** [Harness-engineering principles](https://openai.com/index/harness-engineering/)

---

## Overall Maturity Score: 2.3 / 5 — "Functional but Agent-Hostile"

**Verdict:** The repo has solid bones — a detailed `CLAUDE.md`, a working one-command verify script, and 550+ unit tests in the dashboard. But two orientation docs directly contradict each other, CI is mostly disabled, `bun run lint` fails at the root, and five of nine packages have no tests beyond a smoke assertion or `echo "No tests yet"`. A fresh agent that reads `AGENTS.md` before `CLAUDE.md` will spend significant time looking for paths and commands that no longer exist.

---

## Scores by Dimension

| # | Dimension | Score | Notes |
|---|-----------|-------|-------|
| 1 | Knowledge as system of record | 2/5 | CLAUDE.md accurate; AGENTS.md severely stale and contradicts it |
| 2 | Architecture enforced mechanically | 2/5 | Only one mechanical guard (useEffect ESLint rule) |
| 3 | Feedback loops | 3/5 | typecheck + test pass; lint broken; OCR excluded from root verify |
| 4 | Runtime legibility | 2/5 | Local-stack setup undocumented, no seed data, PowerShell-only scripts |
| 5 | Plans & skills | 3/5 | Good plans + tech-debt doc; EXECUTION_PLAYBOOK.md paths stale |
| 6 | Entropy control | 2/5 | CI mostly disabled; stale docs undetected; lint broken silently |

---

## What I Ran (Cold-Start Audit)

All commands run from a clean clone (`git clone` via `gh repo clone`) with no prior environment.

### 1. Install
```
bun install
```
**Result:** ✅ PASS — 2946 packages, 20s. No errors.

### 2. Typecheck
```
bun run typecheck   # runs: turbo typecheck (13 packages)
```
**Result:** ✅ PASS — 13/13 packages, 5.87s. Zero errors.

### 3. Tests
```
bun run test        # runs: turbo test (13 packages)
```
**Result:** ✅ PASS — 74 test files, 550 tests (all in `apps/dashboard`). 11 packages pass, including packages with real logic. Worker-email, api, dispatcher, mcp-server emit `echo "No tests yet"` or a trivial smoke assertion; these don't catch regressions.

Warnings observed in `home/page.a11y.test.tsx`:
- `<DashboardContent> is an async Client Component` — not a test failure, but signals a test design issue (async RSC rendered in a sync test context).

### 4. Lint
```
bun run lint        # runs: turbo lint (5 packages with lint scripts)
```
**Result:** ❌ FAIL — `apps/promo` calls `biome check .` but `biome` is not installed; script exits 127. Turborepo aborts at first failure.

When excluding promo:
- `apps/dashboard` (ESLint): **0 errors, 129 warnings** — includes 1 banned `useEffect` and 3 unused-vars.
- `apps/worker-invoice` (Biome): passes.
- `apps/admin` (ESLint): passes.
- `apps/api`: `echo 'TODO: add biome'` — lint is a no-op.
- `apps/worker-email`, `apps/dispatcher`, `apps/mcp-server`: no lint script wired.

### 5. Quick verify script
```
bash scripts/verify-all.sh --quick
```
**Result:** ✅ PASS — runs install + typecheck + test; skips lint and build. All three steps pass.

**Not tested (requires external services):**
- OCR service (`apps/ocr-service/`) — Python FastAPI; needs `python3.12`, `venv`, and service credentials. Not included in root `verify-all.sh`.
- Any end-to-end flow (requires Supabase, Pub/Sub, Clerk, GCS).

---

## Friction Points Observed

1. **AGENTS.md describes a non-existent codebase** — The file describes `backend/worker-invoice-processor/` (Python FastAPI), `frontend/client/`, and `backend/shared/` — paths that do not exist. The actual code lives in `apps/` and `packages/`. An agent reading AGENTS.md first will issue commands against wrong paths and fail silently or receive confusing errors.

2. **`bun run lint` fails out of the box** — `apps/promo` specifies `biome check .` in its `package.json` but Biome is not installed there. Turborepo aborts on first failure so lint for the other packages never runs to completion. No CI gate catches this because CI is disabled.

3. **CI is mostly disabled** — Only `deploy-frontend.yml` is active. `ci.yml.disabled` (which covers frontend, worker-invoice, worker-email, dispatcher, admin, api, mcp-server, and ocr-service) has been renamed to `.disabled`. No automated test/lint gate runs on pull requests for any service except dashboard deploys.

4. **Several apps have no wired tests** — Of the 10 apps (`admin`, `api`, `dashboard`, `deploy-cli`, `dispatcher`, `mcp-server`, `ocr-service`, `promo`, `worker-email`, `worker-invoice`) + 4 packages (`invoice`, `mailer`, `notifications`, `shared`): `apps/worker-email`, `apps/api`, `apps/dispatcher`, `apps/mcp-server` each print `"No tests yet"`. `apps/worker-invoice` has a single smoke assertion (`1+1 = 2`). `apps/deploy-cli` has a test file (`tests/deploy-runner.test.ts`) but no `test` script wired in its `package.json`, so turbo skips it. A green `bun run test` does not mean these services are tested.

5. **EXECUTION_PLAYBOOK.md references old paths** — Section 3 ("Required QA Gates") instructs agents to run in `worker-invoice-processor/` (Python ruff/mypy/pytest) and `frontend/`. Those paths don't exist in the current monorepo layout (code is under `apps/` and `packages/`). An agent following this playbook will fail.

6. **OCR service is a silent island** — The only Python service (`apps/ocr-service/`) has real tests (`tests/test_*.py`, 6 files) and its own CLAUDE.md, but is excluded from `scripts/verify-all.sh`. There is no documented way to run it in one command with the rest of the repo.

7. **Local dev requires undocumented external setup** — `docs/local-supabase-setup.md` exists but is Windows/PowerShell-only and covers only Supabase. Running the full pipeline locally also requires GCS, Pub/Sub, Gemini API keys, Clerk, and an OCR service instance. No `docker-compose.yml` or equivalent turnkey setup exists.

8. **PowerShell scripts block Linux/macOS agents** — `scripts/verify-workers.ps1`, `scripts/verify-frontend.ps1`, `scripts/deploy.ps1` are PowerShell-only. Agents on Linux (the common CI/CD runtime) can't run them without PowerShell Core, which is not mentioned as a prerequisite.

---

## Punch List — Ranked by Leverage ÷ Effort

### Tier 1: Quick wins with highest leverage

**1. Replace/retire AGENTS.md** ⭐ _highest leverage, lowest effort_

`AGENTS.md` actively misleads. Remove or replace with a one-paragraph redirect:

```markdown
# AGENTS.md
This repo has migrated to a Bun/TypeScript monorepo. See `CLAUDE.md` for the authoritative
orientation, commands, and conventions. This file is kept for historical reference only.
```

Cost: 5 minutes. Prevents an agent from spending 10–30 minutes looking for paths that don't exist.

**2. Fix `bun run lint` (install Biome in apps/promo)** ⭐ _broken gate, one-line fix_

Add `@biomejs/biome` to `apps/promo/package.json` devDependencies and a `biome.jsonc` config, OR change the lint script to `echo 'No lint configured'` to unblock the turbo pipeline. Without this fix, `bun run lint` always exits non-zero and the rest of the lint pipeline is never reported.

```json
// apps/promo/package.json
"devDependencies": {
  "@biomejs/biome": "^1.9.4"
}
```

Cost: < 30 minutes including testing. Unblocks the only multi-package lint gate.

**3. Re-enable CI (`ci.yml.disabled` → `ci.yml`)** ⭐ _highest system-level impact_

Rename `.github/workflows/ci.yml.disabled` to `.github/workflows/ci.yml`. The job definitions inside are already correct for the current Bun/TypeScript monorepo. Without CI, there is no automated guard against broken typecheck, failing tests, or lint errors landing on main. Note: the OCR service job may need `OCR_*` env secrets wired in GitHub Actions.

GitHub Actions docs: https://docs.github.com/en/actions/writing-workflows/quickstart

Cost: < 1 hour (rename + verify env secrets). Impact: restores the primary quality gate for 8 services.

---

### Tier 2: Moderate effort, significant leverage

**4. Add `bun run lint` to `scripts/verify-all.sh`**

Currently `verify-all.sh` runs install + typecheck + test but skips lint. Add:

```bash
run_step "Lint" bun run lint
```

Only do this after fix #2 above (Biome in promo). Also document OCR service verification in a comment so agents know to run it separately.

**5. Update EXECUTION_PLAYBOOK.md with current paths**

`docs/EXECUTION_PLAYBOOK.md` Section 3 references `worker-invoice-processor/` (Python ruff/mypy/pytest) and `frontend/` — paths that no longer exist. Replace with current commands:
- Bun/TS: `bash scripts/verify-all.sh --quick`
- OCR: `cd apps/ocr-service && python -m pytest tests/ -v --tb=short`

**6. Add a bash alternative to PowerShell scripts**

Create `scripts/verify-workers.sh` and `scripts/verify-frontend.sh` mirroring the `.ps1` variants so Linux agents can run them. The `verify-all.sh` already covers most of this but per-service scripts help targeted CI jobs.

---

### Tier 3: Foundational improvements

**7. Wire unit tests for workers/api/dispatcher/mcp-server**

Five packages currently have no real tests. Even minimal tests for the happy path and one error case would make `bun run test` meaningful for those packages. Priority order: `packages/invoice` pipeline steps (highest business risk), `apps/api` routes, `apps/dispatcher`.

**8. Document ARCHITECTURE.md and create `docs/adr/`**

No top-level `ARCHITECTURE.md` and no Architecture Decision Records. The key design decisions (event-driven Pub/Sub pipeline, multi-provider email intake, two-phase OCR parsing) live only in CLAUDE.md comments or scattered docs. Add an ADR index under `docs/adr/` with at minimum:
- `001-monorepo-bun-turbo.md`
- `002-event-driven-pipeline.md`
- `003-ocr-service-isolation.md`

GitHub: https://github.com/joelparkerhenderson/architecture-decision-record

**9. Add structural boundary tests**

The codebase has a clean port/adapter pattern (`packages/invoice/src/ports/`). Add import-boundary tests using [eslint-plugin-boundaries](https://github.com/javierbrea/eslint-plugin-boundaries) or [dependency-cruiser](https://github.com/sverweij/dependency-cruiser) to enforce that pipeline steps don't import from `apps/` directly and that `packages/shared` doesn't import from `packages/invoice`.

**10. Provide a turnkey local stack**

Document or provide a `docker-compose.yml` or `supabase/config.toml` that starts the full local stack (Supabase, optionally a Pub/Sub emulator). `local-supabase-setup.md` exists but is Windows-only and incomplete. A single `make dev-up` target would let agents run integration tests in isolation.

---

## Summary: What a Fresh Agent Can and Cannot Do Today

| Goal | Can do? | Notes |
|------|---------|-------|
| Understand what the repo does | ✅ | CLAUDE.md is accurate and detailed |
| Find the right file for a task | ✅ | CLAUDE.md has layout + key file pointers |
| Install and run typecheck | ✅ | `bun install && bun run typecheck` — clean pass |
| Run unit tests | ✅ | `bun run test` — 550 tests pass |
| Run lint end-to-end | ❌ | Fails on apps/promo biome not found |
| Know if a change is safe | ⚠️ | Only if touching dashboard; workers have no tests |
| Run full verify in one command | ⚠️ | `scripts/verify-all.sh --quick` works but excludes lint + OCR |
| Set up local dev environment | ❌ | Requires external services; no turnkey recipe |
| Follow AGENTS.md | ❌ | File describes non-existent Python backend |
| Run CI on a PR | ❌ | CI is disabled except deploy-frontend.yml |
