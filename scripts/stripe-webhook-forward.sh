#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────
# Stripe CLI webhook forwarding for local development.
#
# Prerequisites:
#   brew install stripe/stripe-cli/stripe
#   stripe login          # one-time browser auth
#
# Usage:
#   ./scripts/stripe-webhook-forward.sh              # default: frontend
#   ./scripts/stripe-webhook-forward.sh --workers     # forward to workers
#   ./scripts/stripe-webhook-forward.sh --all         # forward to both
#
# The script prints the webhook signing secret on startup. Copy it
# into your .env as STRIPE_WEBHOOK_SECRET.
# ──────────────────────────────────────────────────────────────────
set -euo pipefail

FRONTEND_URL="${FRONTEND_URL:-http://localhost:3000/api/webhooks/stripe}"
WORKERS_URL="${WORKERS_URL:-http://localhost:8000/webhooks/stripe}"

# Stripe events relevant to Invoice Intelligence billing
EVENTS=(
  checkout.session.completed
  customer.subscription.created
  customer.subscription.updated
  customer.subscription.deleted
  invoice.payment_succeeded
  invoice.payment_failed
)

EVENTS_FLAG=$(IFS=,; echo "${EVENTS[*]}")

usage() {
  echo "Usage: $0 [--frontend|--workers|--all]"
  echo ""
  echo "  --frontend   Forward to Next.js (default): ${FRONTEND_URL}"
  echo "  --workers    Forward to FastAPI workers: ${WORKERS_URL}"
  echo "  --all        Forward to both endpoints"
  exit 1
}

forward_to() {
  local url="$1"
  echo "→ Forwarding Stripe webhooks to: ${url}"
  echo "→ Events: ${EVENTS_FLAG}"
  echo ""
  stripe listen \
    --forward-to "${url}" \
    --events "${EVENTS_FLAG}"
}

if ! command -v stripe &>/dev/null; then
  echo "Error: Stripe CLI not found. Install with: brew install stripe/stripe-cli/stripe"
  exit 1
fi

MODE="${1:---frontend}"

case "${MODE}" in
  --frontend)
    forward_to "${FRONTEND_URL}"
    ;;
  --workers)
    forward_to "${WORKERS_URL}"
    ;;
  --all)
    echo "→ Starting parallel forwarding to frontend + workers"
    echo ""
    stripe listen \
      --forward-to "${FRONTEND_URL}" \
      --forward-connect-to "${WORKERS_URL}" \
      --events "${EVENTS_FLAG}"
    ;;
  --help|-h)
    usage
    ;;
  *)
    echo "Error: Unknown option '${MODE}'"
    usage
    ;;
esac
