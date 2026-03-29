#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Pre-commit verification script
# Runs lint, type-check, and tests for all three codebases.
# Usage: bash scripts/verify-all.sh [--quick]
#   --quick  Skip build and perf budget (faster, still catches real issues)
# ---------------------------------------------------------------------------

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
QUICK=false
FAILED=0
RESULTS=()

if [[ "${1:-}" == "--quick" ]]; then
  QUICK=true
fi

# -- Helpers ----------------------------------------------------------------

run_step() {
  local label="$1"
  shift
  echo ""
  echo "========================================"
  echo "  $label"
  echo "========================================"
  if "$@"; then
    RESULTS+=("PASS  $label")
  else
    RESULTS+=("FAIL  $label")
    FAILED=$((FAILED + 1))
  fi
}

# -- Frontend ---------------------------------------------------------------

run_step "Frontend: lint" \
  bash -c "cd '$ROOT_DIR/frontend/client' && npm run lint"

run_step "Frontend: type-check" \
  bash -c "cd '$ROOT_DIR/frontend/client' && npx tsc --noEmit"

run_step "Frontend: tests" \
  bash -c "cd '$ROOT_DIR/frontend/client' && npx vitest run"

if [[ "$QUICK" == false ]]; then
  # Set placeholder env vars for build if not already set
  export NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY="${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:-pk_test_placeholder}"
  export NEXT_PUBLIC_SUPABASE_URL="${NEXT_PUBLIC_SUPABASE_URL:-https://placeholder.supabase.co}"
  export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:-placeholder}"

  run_step "Frontend: build" \
    bash -c "cd '$ROOT_DIR/frontend/client' && npm run build"
fi

# -- Admin ------------------------------------------------------------------

run_step "Admin: lint" \
  bash -c "cd '$ROOT_DIR/frontend/admin' && npm run lint"

run_step "Admin: type-check" \
  bash -c "cd '$ROOT_DIR/frontend/admin' && npx tsc --noEmit"

# Admin has no test suite currently

# -- Worker: Invoice Processor ----------------------------------------------

run_step "Invoice Processor: ruff" \
  bash -c "cd '$ROOT_DIR/backend/worker-invoice-processor' && python -m ruff check src/ tests/"

run_step "Invoice Processor: mypy" \
  bash -c "cd '$ROOT_DIR/backend/worker-invoice-processor' && python -m mypy src/"

run_step "Invoice Processor: tests" \
  bash -c "cd '$ROOT_DIR/backend/worker-invoice-processor' && python -m pytest tests/ -v --tb=short"

# -- Worker: Email Intake ---------------------------------------------------

run_step "Email Intake: ruff" \
  bash -c "cd '$ROOT_DIR/backend/worker-email-intake' && python -m ruff check src/ tests/"

run_step "Email Intake: mypy" \
  bash -c "cd '$ROOT_DIR/backend/worker-email-intake' && python -m mypy src/"

run_step "Email Intake: tests" \
  bash -c "cd '$ROOT_DIR/backend/worker-email-intake' && python -m pytest tests/ -v --tb=short"

# -- Dispatcher -------------------------------------------------------------

run_step "Dispatcher: ruff" \
  bash -c "cd '$ROOT_DIR/backend/dispatcher' && python -m ruff check src/"

run_step "Dispatcher: mypy" \
  bash -c "cd '$ROOT_DIR/backend/dispatcher' && python -m mypy src/"

# -- Summary ----------------------------------------------------------------

echo ""
echo "========================================"
echo "  VERIFICATION SUMMARY"
echo "========================================"
for result in "${RESULTS[@]}"; do
  echo "  $result"
done
echo "----------------------------------------"

if [[ $FAILED -gt 0 ]]; then
  echo "  $FAILED check(s) FAILED -- do NOT commit."
  echo "========================================"
  exit 1
else
  echo "  All checks passed -- safe to commit."
  echo "========================================"
  exit 0
fi
