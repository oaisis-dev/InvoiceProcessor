export interface ServiceConfig {
  key: string;
  imageName: string;
  dockerfile: string;
  buildContext: string;
  cloudRunName: string;
  serviceAccount: string;
  isJob?: boolean;
  /**
   * True for services that bake build-time-only env vars (Next.js NEXT_PUBLIC_*)
   * into their image. Promoting a staging-tagged image to prod would ship the
   * staging values (e.g. Stripe test key) — the CI workflow rebuilds at
   * promotion time with PROD_NEXT_PUBLIC_* secrets. The local CLI does not
   * have those secrets and refuses prod deploys for these services.
   */
  requiresProdRebuild?: boolean;
  /**
   * Set to a hint string (typically pointing at the right CI workflow) when
   * the CLI cannot model the deploy correctly for ANY environment. Today
   * this covers `mcp` — deploy workflow is .disabled and current
   * invoice-mcp:staging-latest image fails the Cloud Run startup probe.
   */
  ciOnlyReason?: string;
  /**
   * For multi-container services: paths to env-specific Cloud Run YAML
   * manifests with __WORKER_IMAGE__ / __OCR_IMAGE__ placeholders. When set,
   * deploy-runner uses `gcloud run services replace <rendered>` instead of
   * `gcloud run deploy --image=...`.
   *
   * Operational note: the manifest references `ocr-service:staging-<sha>`,
   * so OCR service must be built/pushed at the same SHA first. Staging
   * picks up the current `git rev-parse HEAD`, prod uses --promote-sha.
   */
  multiContainerManifest?: {
    staging: string;
    production: string;
  };
  getBuildArgs?: () => string[];
  getExtraDeployArgs?: (environment: string) => string[];
  /**
   * Non-secret runtime env vars to set on every deploy via --update-env-vars.
   *
   * Cloud Run preserves env vars across revisions, so without this, services
   * silently rely on whatever was set by the most recent `terraform apply`
   * — and break invisibly when Terraform hasn't run for an env, when a
   * `gcloud run services replace` strips the manifest, or when a new env is
   * deployed before Terraform. Re-applying these on every deploy makes the
   * deploy self-contained.
   *
   * Secrets (Clerk/Supabase/Stripe keys) are intentionally NOT set here —
   * they stay in Secret Manager and are wired via Terraform `value_source`
   * blocks, which also persist across revisions.
   */
  getRuntimeEnvVars?: (environment: string) => Record<string, string>;
}

const STAGING_HOSTS = {
  backendApi: "https://backend-api-staging-adcjfbpuca-uc.a.run.app",
  ocrService: "https://ocr-service-staging-adcjfbpuca-uc.a.run.app",
};
const PROD_HOSTS = {
  backendApi: "https://backend-api-adcjfbpuca-uc.a.run.app",
  ocrService: "https://ocr-service-adcjfbpuca-uc.a.run.app",
};

export const services: ServiceConfig[] = [
  {
    key: "worker",
    // The TS worker is the runtime service. The Python invoice-worker is
    // legacy and being retired (see runbook §8a Python→TS cutover).
    imageName: "invoice-worker-ts",
    dockerfile: "apps/worker-invoice/Dockerfile",
    buildContext: ".",
    cloudRunName: "invoice-worker-ts",
    serviceAccount: "invoice-worker", // SA name unchanged across the rename
    multiContainerManifest: {
      staging: "deploy/cloudrun/invoice-worker-ts-staging.yaml",
      production: "deploy/cloudrun/invoice-worker-ts.yaml",
    },
  },
  {
    key: "email-intake",
    imageName: "email-intake",
    dockerfile: "apps/worker-email/Dockerfile",
    buildContext: ".",
    cloudRunName: "email-intake",
    serviceAccount: "email-intake",
    isJob: true,
  },
  {
    key: "backend-api",
    imageName: "backend-api",
    dockerfile: "apps/api/Dockerfile",
    buildContext: ".",
    cloudRunName: "backend-api",
    serviceAccount: "backend-api",
    getExtraDeployArgs: (environment: string) => {
      const isProd = environment === "production";
      const corsOrigins = isProd
        ? "https://invoice.openoaisis.com,https://admin.invoiceoaisis.com"
        : "https://invoice-stg.openoaisis.com,https://invoice-frontend-staging-adcjfbpuca-uc.a.run.app,http://localhost:3000";
      const clerkParties = isProd
        ? "https://invoice.openoaisis.com,https://admin.invoiceoaisis.com"
        : "https://invoice.openoaisis.com,https://admin.invoiceoaisis.com,https://invoice-stg.openoaisis.com,https://invoice-frontend-staging-adcjfbpuca-uc.a.run.app,http://localhost:3000";
      const clerkDomains = isProd
        ? "clerk.openoaisis.com"
        : "clerk.openoaisis.com,national-man-42.clerk.accounts.dev";
      // Use || as delimiter since values contain commas (no shell: true, so || is safe)
      return [
        `--update-env-vars=^||^CORS_ORIGINS=${corsOrigins}||CLERK_DOMAIN=${clerkDomains}||CLERK_AUTHORIZED_PARTIES=${clerkParties}`,
      ];
    },
  },
  {
    key: "dispatcher",
    imageName: "notification-dispatcher",
    dockerfile: "apps/dispatcher/Dockerfile",
    buildContext: ".",
    cloudRunName: "notification-dispatcher",
    serviceAccount: "notification-dispatcher",
  },
  {
    key: "frontend",
    imageName: "invoice-frontend",
    dockerfile: "apps/dashboard/Dockerfile",
    buildContext: ".",
    cloudRunName: "invoice-frontend",
    serviceAccount: "invoice-frontend",
    requiresProdRebuild: true,
    getBuildArgs: () => {
      const keys = [
        "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
        "NEXT_PUBLIC_CLERK_DOMAIN",
        "NEXT_PUBLIC_SUPABASE_URL",
        "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
        "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY",
      ];
      return keys.flatMap((k) => ["--build-arg", `${k}=${process.env[k] ?? ""}`]);
    },
    getRuntimeEnvVars: (environment: string) => {
      const isProd = environment === "production";
      const hosts = isProd ? PROD_HOSTS : STAGING_HOSTS;
      return {
        NODE_ENV: "production",
        APP_ENV: environment,
        // Next.js standalone defaults to localhost — must be 0.0.0.0 on Cloud Run.
        HOSTNAME: "0.0.0.0",
        // Both staging + prod live in the same GCP project today.
        GCP_PROJECT_ID: "gen-lang-client-0217982473",
        GCS_BUCKET_NAME: isProd ? "invoice-intel-prod" : "invoice-intel-staging",
        PUBSUB_TOPIC: isProd ? "invoice-processing-prod" : "invoice-processing-staging",
        BACKEND_API_URL: hosts.backendApi,
        // Required by upload route's synchronous .docx → PDF conversion call.
        // Without this, the route falls back to localhost:8081, which doesn't
        // exist in the frontend container, and every .docx upload fails.
        OCR_SERVICE_URL: hosts.ocrService,
      };
    },
  },
  {
    key: "admin",
    imageName: "invoice-admin",
    dockerfile: "apps/admin/Dockerfile",
    buildContext: ".",
    cloudRunName: "invoice-admin",
    serviceAccount: "invoice-admin",
    requiresProdRebuild: true,
    getBuildArgs: () => [
      "--build-arg",
      `NEXT_PUBLIC_GOOGLE_CLIENT_ID=${process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? ""}`,
    ],
  },
  {
    key: "mcp",
    imageName: "invoice-mcp",
    dockerfile: "apps/mcp-server/Dockerfile",
    buildContext: ".",
    cloudRunName: "invoice-mcp",
    serviceAccount: "invoice-mcp",
    ciOnlyReason:
      "deploy-mcp-server.yml is currently .disabled and the latest " +
      "invoice-mcp:staging-latest image fails the Cloud Run startup probe. " +
      "Fix the image (or re-enable the workflow) before deploying.",
  },
  {
    key: "ocr-service",
    imageName: "ocr-service",
    dockerfile: "apps/ocr-service/Dockerfile",
    buildContext: "apps/ocr-service",
    cloudRunName: "ocr-service",
    serviceAccount: "ocr-service",
  },
];
