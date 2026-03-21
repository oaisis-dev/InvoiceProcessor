#!/usr/bin/env bash
# One-time bootstrap for backend-api Cloud Run service.
# After this, CI/CD (deploy-backend-api.yml) handles all future deploys.
#
# Prerequisites:
#   - gcloud auth login
#   - gcloud config set project gen-lang-client-0217982473
#
# Usage:
#   bash scripts/bootstrap-backend-api.sh

set -euo pipefail

PROJECT_ID="gen-lang-client-0217982473"
REGION="us-central1"
SERVICE="backend-api"
SA_NAME="$SERVICE@$PROJECT_ID.iam.gserviceaccount.com"

echo "==> Step 1: Service account"
if ! gcloud iam service-accounts describe "$SA_NAME" &>/dev/null 2>&1; then
  gcloud iam service-accounts create "$SERVICE" \
    --display-name="Backend API service account"
  echo "    Created $SA_NAME"
else
  echo "    Already exists: $SA_NAME"
fi

echo ""
echo "==> Step 2: Secret Manager secrets"
MISSING_SECRETS=()
for SECRET_NAME in supabase-service-role-key clerk-jwt-secret admin-auth-secret; do
  if ! gcloud secrets describe "$SECRET_NAME" &>/dev/null 2>&1; then
    MISSING_SECRETS+=("$SECRET_NAME")
    echo "    MISSING: $SECRET_NAME"
  else
    echo "    OK: $SECRET_NAME"
    gcloud secrets add-iam-policy-binding "$SECRET_NAME" \
      --member="serviceAccount:$SA_NAME" \
      --role="roles/secretmanager.secretAccessor" \
      --quiet &>/dev/null || true
  fi
done

if [ ${#MISSING_SECRETS[@]} -gt 0 ]; then
  echo ""
  echo "    Create missing secrets before deploying:"
  for s in "${MISSING_SECRETS[@]}"; do
    echo "      gcloud secrets create $s --replication-policy=automatic"
    echo "      echo -n 'VALUE' | gcloud secrets versions add $s --data-file=-"
  done
  echo ""
  echo "    Then re-run this script."
  exit 1
fi

echo ""
echo "==> Step 3: Deploy initial Cloud Run service (placeholder)"
# Deploy with a minimal hello-world image first so the service exists.
# CI/CD will deploy the real image on next push to main.
gcloud run deploy "$SERVICE" \
  --image "gcr.io/cloudrun/hello" \
  --region "$REGION" \
  --service-account "$SA_NAME" \
  --platform managed \
  --allow-unauthenticated \
  --set-env-vars "SUPABASE_URL=https://fxyqdiomwtzrdhcpgeak.supabase.co,CORS_ORIGINS=https://www.invoiceoaisis.com" \
  --set-secrets "SUPABASE_SERVICE_ROLE_KEY=supabase-service-role-key:latest,CLERK_JWT_SECRET=clerk-jwt-secret:latest,ADMIN_JWT_SECRET=admin-auth-secret:latest" \
  --port 8080 \
  --memory 512Mi \
  --min-instances 0 \
  --max-instances 3 \
  --quiet

BACKEND_URL=$(gcloud run services describe "$SERVICE" --region "$REGION" --format="value(status.url)")

echo ""
echo "========================================="
echo "Backend API service created at: $BACKEND_URL"
echo "========================================="
echo ""
echo "REMAINING STEPS:"
echo "  1. Add GitHub repo secret:"
echo "     BACKEND_API_URL=$BACKEND_URL"
echo ""
echo "  2. Wire frontend & admin to backend-api now:"
echo "     gcloud run services update invoice-frontend --region $REGION --update-env-vars BACKEND_API_URL=$BACKEND_URL"
echo "     gcloud run services update invoice-admin --region $REGION --update-env-vars BACKEND_API_URL=$BACKEND_URL"
echo ""
echo "  3. Push backend/api/ or backend/shared/ changes to main to trigger the real deploy via CI/CD."
