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
  getBuildArgs?: () => string[];
  getExtraDeployArgs?: (environment: string) => string[];
}

export const services: ServiceConfig[] = [
  {
    key: "worker",
    imageName: "invoice-worker",
    dockerfile: "apps/worker-invoice/Dockerfile",
    buildContext: ".",
    cloudRunName: "invoice-worker",
    serviceAccount: "invoice-worker",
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
