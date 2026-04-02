#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Pre-commit verification script (Bun + Turborepo)
# Runs lint, type-check, and tests for the entire monorepo.
# Usage: bash scripts/verify-all.sh [--quick]
#   --quick  Skip build (faster, still catches real issues)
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

cd "$ROOT_DIR"

# -- Step 1: Install -------------------------------------------------------
run_step "Install dependencies" bun install

# -- Step 2: Typecheck (all packages + apps via Turborepo) -----------------
run_step "TypeScript type check" bun run typecheck

# -- Step 3: Tests (all packages + apps via Turborepo) ---------------------
run_step "Unit tests" bun run test

# -- Step 4: Build (skip with --quick) ------------------------------------
if [[ "$QUICK" == false ]]; then
  run_step "Build" bun run build
fi

# -- Summary ---------------------------------------------------------------
echo ""
echo "========================================"
echo "  SUMMARY"
echo "========================================"
for r in "${RESULTS[@]}"; do
  echo "  $r"
done
echo ""

if [[ $FAILED -gt 0 ]]; then
  echo "FAILED: $FAILED step(s) failed"
  exit 1
else
  echo "ALL PASSED"
fi
