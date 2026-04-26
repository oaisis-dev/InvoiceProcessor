#!/usr/bin/env bash
#
# Local deploy script — replaces GitHub Actions deploy workflows.
#
# Usage:
#   ./scripts/deploy.sh <service> [--env staging|production] [--promote-sha <sha>]
#
# Examples:
#   ./scripts/deploy.sh worker          # deploy invoice-worker to staging
#   ./scripts/deploy.sh frontend        # deploy frontend to staging
#   ./scripts/deploy.sh all             # deploy ALL services to staging
#   ./scripts/deploy.sh worker --env production --promote-sha abc123
#
# Prerequisites:
#   - gcloud CLI authenticated (gcloud auth login)
#   - Docker running
#   - For frontend builds: .env.deploy file with build-arg secrets (see below)

set -euo pipefail

# ── Constants ──────────────────────────────────────────────────────────────────
PROJECT_ID="gen-lang-client-0217982473"
REGION="us-central1"
REGISTRY="${REGION}-docker.pkg.dev/${PROJECT_ID}/invoice-intelligence"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

# ── Defaults ───────────────────────────────────────────────────────────────────
ENVIRONMENT="staging"
PROMOTE_SHA=""

# ── Parse args ─────────────────────────────────────────────────────────────────
SERVICE="${1:-}"
shift || true

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env)        ENVIRONMENT="$2"; shift 2 ;;
    --promote-sha) PROMOTE_SHA="$2"; shift 2 ;;
    *)            echo "Unknown option: $1"; exit 1 ;;
  esac
done

if [[ -z "$SERVICE" ]]; then
  echo "Usage: deploy.sh <service> [--env staging|production] [--promote-sha <sha>]"
  echo ""
  echo "Services: worker, email-intake, backend-api, dispatcher, frontend, admin, mcp, ocr-service, all"
  exit 1
fi

# Guard: frontend + admin bake NEXT_PUBLIC_* (Stripe live key, etc.) into the
# JS bundle at build time, so promoting a staging-tagged image to prod would
# ship test-mode Stripe to real users. Force these through the CI workflow,
# which rebuilds at promotion time with PROD_NEXT_PUBLIC_* secrets.
if [[ "$ENVIRONMENT" == "production" ]] && { [[ "$SERVICE" == "frontend" ]] || [[ "$SERVICE" == "admin" ]] || [[ "$SERVICE" == "all" ]]; }; then
  if [[ "$SERVICE" == "all" ]]; then
    echo "ERROR: 'all' to production is not supported by this script — frontend and admin must rebuild with prod build args."
  else
    echo "ERROR: Production deploys of '${SERVICE}' must go through the CI workflow."
  fi
  echo "Run: gh workflow run deploy-${SERVICE}.yml -f environment=production -f promote_sha=<sha>"
  echo "Reason: Next.js inlines NEXT_PUBLIC_* into the bundle at build time, so the prod image must be rebuilt with prod values (Stripe live key, prod Supabase, etc.)."
  exit 1
fi

# ── Helpers ────────────────────────────────────────────────────────────────────
GIT_SHA="$(git -C "$REPO_ROOT" rev-parse --short HEAD)"

info()  { echo -e "\033[1;34m==>\033[0m $*"; }
error() { echo -e "\033[1;31mERROR:\033[0m $*" >&2; exit 1; }

configure_docker() {
  info "Configuring Docker for Artifact Registry..."
  gcloud auth configure-docker "${REGION}-docker.pkg.dev" --quiet
}

resolve_env() {
  # $1 = image name, $2 = service account prefix
  local IMAGE_NAME="$1"
  local SA_PREFIX="$2"

  if [[ "$ENVIRONMENT" == "production" ]]; then
    if [[ -n "$PROMOTE_SHA" ]]; then
      IMAGE_REF="${REGISTRY}/${IMAGE_NAME}:staging-${PROMOTE_SHA}"
    else
      IMAGE_REF="${REGISTRY}/${IMAGE_NAME}:staging-latest"
      info "No --promote-sha given, using staging-latest for ${IMAGE_NAME}"
    fi
    SA_SUFFIX=""
    SECRET_PREFIX=""
  else
    IMAGE_REF="${REGISTRY}/${IMAGE_NAME}:staging-${GIT_SHA}"
    SA_SUFFIX="-stg"
    SECRET_PREFIX="${ENVIRONMENT}-"
  fi
}

build_and_push() {
  # $1 = image name, $2 = Dockerfile path, $3 = build context, $4... = extra docker build args
  local IMAGE_NAME="$1"
  local DOCKERFILE="$2"
  local BUILD_CONTEXT="$3"
  shift 3

  if [[ "$ENVIRONMENT" == "production" ]]; then
    info "Production deploy — skipping build (promoting existing image)"
    return
  fi

  info "Building ${IMAGE_NAME}..."
  docker build \
    -f "$DOCKERFILE" \
    -t "${REGISTRY}/${IMAGE_NAME}:staging-${GIT_SHA}" \
    -t "${REGISTRY}/${IMAGE_NAME}:staging-latest" \
    "$@" \
    "$BUILD_CONTEXT"

  info "Pushing ${IMAGE_NAME}..."
  docker push "${REGISTRY}/${IMAGE_NAME}" --all-tags
}

deploy_service() {
  # $1 = Cloud Run service name, $2... = extra gcloud flags
  local SVC_NAME="$1"
  shift

  info "Deploying ${SVC_NAME} (${ENVIRONMENT}) → ${IMAGE_REF}"
  gcloud run deploy "$SVC_NAME" \
    --image "$IMAGE_REF" \
    --region "$REGION" \
    --project "$PROJECT_ID" \
    "$@"

  # Always route 100% traffic to latest revision (prevents stale pins from rollbacks)
  gcloud run services update-traffic "$SVC_NAME" \
    --to-latest \
    --region "$REGION" \
    --project "$PROJECT_ID"

  info "✓ ${SVC_NAME} deployed successfully"
}

deploy_job() {
  # $1 = Cloud Run Job name
  local JOB_NAME="$1"

  info "Updating job ${JOB_NAME} (${ENVIRONMENT}) → ${IMAGE_REF}"
  gcloud run jobs update "$JOB_NAME" \
    --image "$IMAGE_REF" \
    --region "$REGION" \
    --project "$PROJECT_ID"

  info "✓ ${JOB_NAME} updated successfully"
}

# ── Load frontend secrets from .env.deploy if present ──────────────────────────
load_env_deploy() {
  local ENV_FILE="${REPO_ROOT}/.env.deploy"
  if [[ -f "$ENV_FILE" ]]; then
    info "Loading build args from .env.deploy"
    set -a
    source "$ENV_FILE"
    set +a
  else
    echo "  ⚠  No .env.deploy found — frontend builds may fail without build args"
    echo "  Create ${REPO_ROOT}/.env.deploy with:"
    echo "    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=..."
    echo "    NEXT_PUBLIC_CLERK_DOMAIN=..."
    echo "    NEXT_PUBLIC_SUPABASE_URL=..."
    echo "    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=..."
    echo "    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=..."
    echo "    NEXT_PUBLIC_GOOGLE_CLIENT_ID=..."
  fi
}

# ── Service deploy functions ───────────────────────────────────────────────────

deploy_worker() {
  resolve_env "invoice-worker" "invoice-worker"
  local SVC_NAME="invoice-worker"
  [[ "$ENVIRONMENT" != "production" ]] && SVC_NAME="invoice-worker-${ENVIRONMENT}"

  build_and_push "invoice-worker" \
    "${REPO_ROOT}/apps/worker-invoice/Dockerfile" \
    "$REPO_ROOT"

  deploy_service "$SVC_NAME" \
    --service-account="invoice-worker${SA_SUFFIX}@${PROJECT_ID}.iam.gserviceaccount.com"
}

deploy_email_intake() {
  resolve_env "email-intake" "email-intake"
  local JOB_NAME="email-intake"
  [[ "$ENVIRONMENT" != "production" ]] && JOB_NAME="email-intake-${ENVIRONMENT}"

  build_and_push "email-intake" \
    "${REPO_ROOT}/apps/worker-email/Dockerfile" \
    "$REPO_ROOT"

  deploy_job "$JOB_NAME"
}

deploy_backend_api() {
  resolve_env "backend-api" "backend-api"
  local SVC_NAME="backend-api"
  local CORS_ORIGINS CLERK_PARTIES CLERK_DOMAINS
  if [[ "$ENVIRONMENT" == "production" ]]; then
    SVC_NAME="backend-api"
    CORS_ORIGINS="https://invoice.openoaisis.com,https://admin.invoiceoaisis.com"
    CLERK_PARTIES="https://invoice.openoaisis.com,https://admin.invoiceoaisis.com"
    CLERK_DOMAINS="clerk.openoaisis.com"
  else
    SVC_NAME="backend-api-${ENVIRONMENT}"
    CORS_ORIGINS="https://invoice-stg.openoaisis.com,https://invoice-frontend-staging-adcjfbpuca-uc.a.run.app,http://localhost:3000"
    CLERK_PARTIES="https://invoice.openoaisis.com,https://admin.invoiceoaisis.com,https://invoice-stg.openoaisis.com,https://invoice-frontend-staging-adcjfbpuca-uc.a.run.app,http://localhost:3000"
    CLERK_DOMAINS="clerk.openoaisis.com,national-man-42.clerk.accounts.dev"
  fi

  build_and_push "backend-api" \
    "${REPO_ROOT}/apps/api/Dockerfile" \
    "$REPO_ROOT"

  deploy_service "$SVC_NAME" \
    --service-account="backend-api${SA_SUFFIX}@${PROJECT_ID}.iam.gserviceaccount.com" \
    --update-env-vars="^||^CORS_ORIGINS=${CORS_ORIGINS}||CLERK_DOMAIN=${CLERK_DOMAINS}||CLERK_AUTHORIZED_PARTIES=${CLERK_PARTIES}"
}

deploy_dispatcher() {
  resolve_env "notification-dispatcher" "notification-dispatcher"
  local SVC_NAME="notification-dispatcher"
  [[ "$ENVIRONMENT" != "production" ]] && SVC_NAME="notification-dispatcher-${ENVIRONMENT}"

  build_and_push "notification-dispatcher" \
    "${REPO_ROOT}/apps/dispatcher/Dockerfile" \
    "$REPO_ROOT"

  deploy_service "$SVC_NAME" \
    --service-account="notification-dispatcher${SA_SUFFIX}@${PROJECT_ID}.iam.gserviceaccount.com"
}

deploy_frontend() {
  load_env_deploy
  resolve_env "invoice-frontend" "invoice-frontend"
  local SVC_NAME="invoice-frontend"
  [[ "$ENVIRONMENT" != "production" ]] && SVC_NAME="invoice-frontend-${ENVIRONMENT}"

  build_and_push "invoice-frontend" \
    "${REPO_ROOT}/apps/dashboard/Dockerfile" \
    "$REPO_ROOT" \
    --build-arg "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:-}" \
    --build-arg "NEXT_PUBLIC_CLERK_DOMAIN=${NEXT_PUBLIC_CLERK_DOMAIN:-}" \
    --build-arg "NEXT_PUBLIC_SUPABASE_URL=${NEXT_PUBLIC_SUPABASE_URL:-}" \
    --build-arg "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:-}" \
    --build-arg "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=${NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY:-}"

  deploy_service "$SVC_NAME" \
    --service-account="invoice-frontend${SA_SUFFIX}@${PROJECT_ID}.iam.gserviceaccount.com"
}

deploy_admin() {
  load_env_deploy
  resolve_env "invoice-admin" "invoice-admin"
  local SVC_NAME="invoice-admin"
  [[ "$ENVIRONMENT" != "production" ]] && SVC_NAME="invoice-admin-${ENVIRONMENT}"

  build_and_push "invoice-admin" \
    "${REPO_ROOT}/apps/admin/Dockerfile" \
    "$REPO_ROOT" \
    --build-arg "NEXT_PUBLIC_GOOGLE_CLIENT_ID=${NEXT_PUBLIC_GOOGLE_CLIENT_ID:-}"

  deploy_service "$SVC_NAME" \
    --service-account="invoice-admin${SA_SUFFIX}@${PROJECT_ID}.iam.gserviceaccount.com"
}

deploy_mcp() {
  resolve_env "invoice-mcp" "invoice-mcp"
  local SVC_NAME="invoice-mcp"
  [[ "$ENVIRONMENT" != "production" ]] && SVC_NAME="invoice-mcp-${ENVIRONMENT}"

  build_and_push "invoice-mcp" \
    "${REPO_ROOT}/apps/mcp-server/Dockerfile" \
    "$REPO_ROOT"

  deploy_service "$SVC_NAME" \
    --service-account="invoice-mcp${SA_SUFFIX}@${PROJECT_ID}.iam.gserviceaccount.com"
}

deploy_ocr_service() {
  resolve_env "ocr-service" "ocr-service"
  local SVC_NAME="ocr-service"
  [[ "$ENVIRONMENT" != "production" ]] && SVC_NAME="ocr-service-${ENVIRONMENT}"

  build_and_push "ocr-service" \
    "${REPO_ROOT}/apps/ocr-service/Dockerfile" \
    "${REPO_ROOT}/apps/ocr-service"

  deploy_service "$SVC_NAME" \
    --service-account="ocr-service${SA_SUFFIX}@${PROJECT_ID}.iam.gserviceaccount.com"
}

# ── Main ───────────────────────────────────────────────────────────────────────
configure_docker

case "$SERVICE" in
  worker)       deploy_worker ;;
  email-intake) deploy_email_intake ;;
  backend-api)  deploy_backend_api ;;
  dispatcher)   deploy_dispatcher ;;
  frontend)     deploy_frontend ;;
  admin)        deploy_admin ;;
  mcp)          deploy_mcp ;;
  ocr-service)  deploy_ocr_service ;;
  all)
    info "Deploying ALL services to ${ENVIRONMENT}..."
    deploy_worker
    deploy_email_intake
    deploy_backend_api
    deploy_dispatcher
    deploy_frontend
    deploy_admin
    deploy_mcp
    deploy_ocr_service
    info "All services deployed!"
    ;;
  *)
    error "Unknown service: ${SERVICE}. Valid: worker, email-intake, backend-api, dispatcher, frontend, admin, mcp, ocr-service, all"
    ;;
esac
