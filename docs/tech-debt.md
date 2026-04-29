# Tech debt

Pending non-urgent fixes that have a real-state workaround in place. Each entry should record the workaround, the proper fix, and how to verify after.

## OCR service: worker-invoice client doesn't send Cloud Run ID tokens

**Status:** Workaround in place — `allUsers:roles/run.invoker` granted on `ocr-service` and `ocr-service-staging` to allow unauthenticated calls. **Public exposure** of the OCR endpoints; revert as soon as the proper fix ships. The binding is managed by Terraform: see `infra/cloud_run_ocr.tf` resource `google_cloud_run_v2_service_iam_member.ocr_public_temporary`.

**Symptom:** `POST /parse-and-extract` returns Cloud Run's standard 403 HTML page (`Your client does not have permission to get URL`) when `allUsers` is not granted, because the worker's HTTP client never adds an `Authorization` header.

**Root cause:**

- [packages/invoice/src/adapters/ocr-service-client.ts](../packages/invoice/src/adapters/ocr-service-client.ts) (`parseAndExtract`) calls `fetch(${baseUrl}/parse-and-extract, { method: "POST", headers: { "Content-Type": "application/json" }, ... })` with no Cloud Run service-to-service auth.
- The worker SA `invoice-worker@gen-lang-client-0217982473.iam.gserviceaccount.com` has `roles/run.invoker` at project level, but Cloud Run rejects the request as anonymous *before* evaluating IAM because no bearer token is present.
- The dashboard's chat route at [apps/dashboard/src/app/api/chat/route.ts:46,92-96](../apps/dashboard/src/app/api/chat/route.ts) shows the correct pattern (fetch ID token from `metadata.google.internal`, pass as `Authorization: Bearer`).
- Same gap likely exists in [packages/shared/src/utils/docx-conversion-client.ts](../packages/shared/src/utils/docx-conversion-client.ts) (`/convert/docx-to-pdf`).

**Proper fix:**

1. Add an inline `getIdToken(audience)` helper to `OcrServiceClient` that fetches an OIDC ID token from `http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=<base-url>` (header `Metadata-Flavor: Google`). Cache in a module-scoped `Map` with ~50 min TTL. Return `null` on metadata-server unreachable so local dev (no metadata server) proceeds without auth.
2. Pass the token as `Authorization: Bearer <token>` on every OCR call (`parseAndExtract`, plus any future endpoints).
3. Apply the same pattern to `docx-conversion-client.ts` so the dashboard's `.docx` upload path doesn't break the same way.
4. Build + deploy worker-invoice (and frontend, since `packages/shared/**` is in its build) to staging via push to main → `deploy-ts-worker-invoice.yml` and `deploy-frontend.yml` both auto-fire on path match. Smoke-test staging with a real PDF upload.
5. Promote both to prod via `depot ci dispatch ... --workflow deploy-ts-worker-invoice.yml --input environment=production --input promote_sha=<main-HEAD>` (and same for frontend).

**Revert step (do this once proper fix is verified in prod):**

1. Delete the `google_cloud_run_v2_service_iam_member.ocr_public_temporary` resource block in `infra/cloud_run_ocr.tf`.
2. Apply on staging:
   ```sh
   cd infra
   terraform init -reconfigure -backend-config="prefix=terraform/staging"
   terraform apply -var-file=staging.tfvars \
     -target='google_cloud_run_v2_service_iam_member.ocr_public_temporary'
   ```
3. Apply on prod:
   ```sh
   terraform init -reconfigure -backend-config="prefix=terraform/production"
   terraform apply -var-file=terraform.tfvars \
     -target='google_cloud_run_v2_service_iam_member.ocr_public_temporary'
   ```
4. Re-init back to staging:
   ```sh
   terraform init -reconfigure -backend-config="prefix=terraform/staging"
   ```

After revert, hit `POST https://ocr-service-adcjfbpuca-uc.a.run.app/parse-and-extract` from an unauthenticated client (e.g., `curl`); should now return 403. Then upload a real PDF through the dashboard; worker logs should show `dispatch.success` rather than the 403 HTML page.

**Why this is debt and not a "fix immediately":** the OCR service holds the Supabase secret key and Gemini API access, and runs untrusted PDF parsing — being publicly invokable lets attackers DoS the endpoint and burn paid Gemini tokens (though they can't actually read user invoices, since file paths only resolve in the bound Supabase project's private storage). Revert as soon as the auth-token client lands.

**Originally diagnosed:** 2026-04-29, during prod hotfix session that followed the dispatcher EADDRINUSE + EMAIL_PROVIDER work.
