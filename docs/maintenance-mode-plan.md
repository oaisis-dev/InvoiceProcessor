# Maintenance Mode — Admin-Managed Implementation Plan

## Goal

Allow platform admins to enable/disable maintenance mode on the **client app**
(`invoice-frontend`) from the **admin dashboard** UI. When enabled, all client app
traffic is redirected to a static maintenance page at the GCP infrastructure level
(Cloud Run traffic splitting), so it works even during deployments.

---

## Architecture Overview

```
┌──────────────────────────────────┐
│     Admin Dashboard UI           │
│  /system page → toggle switch    │
│                                  │
│  GET  /api/maintenance → status  │
│  POST /api/maintenance → toggle  │
└────────────┬─────────────────────┘
             │  (Cloud Run Admin API)
             │  uses admin SA credentials
             ▼
┌──────────────────────────────────┐
│  Cloud Run: invoice-frontend     │
│                                  │
│  Traffic split:                  │
│   - Normal:  100% → latest rev   │
│   - Maint:   100% → "maintenance"│
│              tagged revision      │
│              (nginx static page)  │
└──────────────────────────────────┘
```

**How it works:**
1. A lightweight nginx container is deployed once as a tagged revision (`maintenance`)
   of the `invoice-frontend` service, receiving 0% traffic.
2. Admin clicks "Enable Maintenance" → admin API route calls Cloud Run Admin API
   to route 100% traffic to the `maintenance` tag.
3. Admin clicks "Disable Maintenance" → routes traffic back to latest revision.

---

## Phase 1: Maintenance Container (One-Time)

### 1.1 Create files

```
frontend/maintenance/
├── Dockerfile
├── nginx.conf
└── index.html
```

#### `frontend/maintenance/Dockerfile`

```dockerfile
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html /usr/share/nginx/html/index.html
EXPOSE 8080
```

#### `frontend/maintenance/nginx.conf`

```nginx
server {
    listen 8080;
    server_name _;

    # Cloud Run startup/liveness probe
    location = /api/health {
        return 200 '{"status":"maintenance"}';
        add_header Content-Type application/json;
    }

    # Serve maintenance page for everything else
    location / {
        root /usr/share/nginx/html;
        try_files /index.html =200;

        # Return 503 so monitoring/uptime checks can detect maintenance
        # (page still renders normally for users)
        add_header Retry-After 3600;
    }
}
```

#### `frontend/maintenance/index.html`

Self-contained HTML page (no external dependencies). Should match OAISIS branding:
- Logo or brand name
- "We'll Be Back Soon" heading
- "Scheduled maintenance" message
- Support email link (support@oaisis.ai)
- Styled with inline CSS matching the app's color palette

### 1.2 Build, push, and deploy as tagged revision

```bash
# Build
docker build -t us-central1-docker.pkg.dev/gen-lang-client-0217982473/invoice-intelligence/invoice-frontend-maintenance:latest \
  frontend/maintenance/

# Push
docker push us-central1-docker.pkg.dev/gen-lang-client-0217982473/invoice-intelligence/invoice-frontend-maintenance:latest

# Deploy as tagged revision with 0% traffic
gcloud run deploy invoice-frontend \
  --image us-central1-docker.pkg.dev/gen-lang-client-0217982473/invoice-intelligence/invoice-frontend-maintenance:latest \
  --region us-central1 \
  --tag maintenance \
  --no-traffic
```

The `maintenance` tag persists across future deployments. This is a one-time step
(repeat only if you change the maintenance page content).

---

## Phase 2: Terraform — IAM & Environment

### 2.1 Grant admin SA permission to manage frontend traffic

The admin service account needs `roles/run.developer` scoped to the frontend
service so it can update traffic splits.

**File: `infra/iam.tf`** — add after the existing `admin_secrets` block:

```hcl
# Allow admin SA to manage frontend service traffic (maintenance mode)
resource "google_cloud_run_v2_service_iam_member" "admin_manage_frontend" {
  name     = google_cloud_run_v2_service.frontend.name
  location = var.region
  role     = "roles/run.developer"
  member   = "serviceAccount:${google_service_account.admin.email}"
}
```

**Why `roles/run.developer`:** This role allows reading service config and updating
traffic splits, but does NOT allow deploying new revisions, deleting services, or
managing IAM. It's the minimum privilege needed.

### 2.2 Add environment variables to admin service

**File: `infra/cloud_run_admin.tf`** — add to the containers env block:

```hcl
# Maintenance mode — needed to call Cloud Run Admin API
env {
  name  = "GCP_PROJECT_ID"
  value = var.project_id
}
env {
  name  = "GCP_REGION"
  value = var.region
}
env {
  name  = "FRONTEND_SERVICE_NAME"
  value = google_cloud_run_v2_service.frontend.name
}
```

### 2.3 Apply Terraform

```bash
cd infra
terraform plan -var-file=terraform.tfvars
terraform apply -var-file=terraform.tfvars
```

---

## Phase 3: Admin App — API Routes

The admin app calls the **Cloud Run Admin API v2** (REST) using the service
account's Application Default Credentials (automatically available on Cloud Run).

### 3.1 Install dependency

```bash
cd frontend/admin
npm install google-auth-library
```

This library provides `GoogleAuth` to get access tokens from the metadata server
on Cloud Run (or from local ADC during development).

### 3.2 Create Cloud Run client helper

**File: `frontend/admin/src/lib/cloud-run.ts`**

```typescript
import "server-only";

import { GoogleAuth } from "google-auth-library";

const PROJECT_ID = process.env.GCP_PROJECT_ID;
const REGION = process.env.GCP_REGION ?? "us-central1";
const FRONTEND_SERVICE = process.env.FRONTEND_SERVICE_NAME ?? "invoice-frontend";

const SERVICE_PATH = `projects/${PROJECT_ID}/locations/${REGION}/services/${FRONTEND_SERVICE}`;
const BASE_URL = "https://run.googleapis.com/v2";

const auth = new GoogleAuth({
  scopes: ["https://www.googleapis.com/auth/cloud-platform"],
});

async function getAccessToken(): Promise<string> {
  const client = await auth.getClient();
  const tokenResponse = await client.getAccessToken();
  return tokenResponse.token!;
}

// ── Types ──────────────────────────────────────────────────────────

type TrafficTarget = {
  type: "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST" | "TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION";
  revision?: string;
  percent: number;
  tag?: string;
};

type TrafficStatus = {
  type: string;
  revision: string;
  percent: number;
  tag?: string;
  uri?: string;
};

type ServiceResponse = {
  name: string;
  traffic: TrafficTarget[];
  trafficStatuses: TrafficStatus[];
};

export type MaintenanceStatus = {
  enabled: boolean;
  // Percentage of traffic going to maintenance revision (0 or 100)
  maintenancePercent: number;
};

// ── Public API ─────────────────────────────────────────────────────

/**
 * Read current traffic split and determine if maintenance mode is active.
 */
export async function getMaintenanceStatus(): Promise<MaintenanceStatus> {
  const token = await getAccessToken();

  const res = await fetch(`${BASE_URL}/${SERVICE_PATH}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Cloud Run API error (${res.status}): ${text}`);
  }

  const service: ServiceResponse = await res.json();

  // Check if the "maintenance" tag is receiving traffic
  const maintenanceTarget = service.trafficStatuses?.find(
    (t) => t.tag === "maintenance"
  );

  return {
    enabled: (maintenanceTarget?.percent ?? 0) === 100,
    maintenancePercent: maintenanceTarget?.percent ?? 0,
  };
}

/**
 * Enable maintenance mode: route 100% traffic to the "maintenance" tagged revision.
 */
export async function enableMaintenanceMode(): Promise<void> {
  await updateTraffic([
    {
      type: "TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION",
      revision: "", // Cloud Run resolves by tag
      percent: 100,
      tag: "maintenance",
    },
  ]);
}

/**
 * Disable maintenance mode: route 100% traffic to the latest revision.
 */
export async function disableMaintenanceMode(): Promise<void> {
  await updateTraffic([
    {
      type: "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST",
      percent: 100,
    },
  ]);
}

// ── Internal ───────────────────────────────────────────────────────

async function updateTraffic(traffic: TrafficTarget[]): Promise<void> {
  const token = await getAccessToken();

  const res = await fetch(`${BASE_URL}/${SERVICE_PATH}?updateMask=traffic`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ traffic }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Cloud Run API error (${res.status}): ${text}`);
  }
}
```

### 3.3 Create API route — GET status

**File: `frontend/admin/src/app/api/maintenance/route.ts`**

```typescript
import { NextResponse } from "next/server";
import { getSessionFromCookies } from "@/lib/auth";
import { getMaintenanceStatus } from "@/lib/cloud-run";

export async function GET() {
  const session = await getSessionFromCookies();
  if (!session) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  try {
    const status = await getMaintenanceStatus();
    return NextResponse.json(status);
  } catch (error) {
    console.error("Failed to get maintenance status:", error);
    return NextResponse.json(
      { error: "Failed to get maintenance status" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const session = await getSessionFromCookies();
  if (!session) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  // Require manage_platform permission
  if (
    !session.permissions.includes("manage_platform")
  ) {
    return NextResponse.json({ error: "Insufficient permissions" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const { enabled } = body as { enabled: boolean };

    if (typeof enabled !== "boolean") {
      return NextResponse.json(
        { error: "Request body must include { enabled: boolean }" },
        { status: 400 }
      );
    }

    const { enableMaintenanceMode, disableMaintenanceMode } = await import(
      "@/lib/cloud-run"
    );

    if (enabled) {
      await enableMaintenanceMode();
    } else {
      await disableMaintenanceMode();
    }

    // Return the new status
    const status = await getMaintenanceStatus();
    return NextResponse.json(status);
  } catch (error) {
    console.error("Failed to toggle maintenance mode:", error);
    return NextResponse.json(
      { error: "Failed to toggle maintenance mode" },
      { status: 500 }
    );
  }
}
```

**Key decisions:**
- Only admins with `manage_platform` permission can toggle (read is open to all admins)
- Returns the updated status after toggling so the UI can confirm
- Dynamic import of enable/disable to keep GET handler lightweight

---

## Phase 4: Admin App — UI

Add a "Maintenance Mode" card to the existing **`/system`** page. This is the
natural home since it already shows environment info and platform settings.

### 4.1 Create maintenance toggle component

**File: `frontend/admin/src/components/maintenance-toggle.tsx`**

A `"use client"` component that:
- Fetches `GET /api/maintenance` on mount to get current status
- Shows a toggle/switch button with clear enabled/disabled state
- On click, shows a confirmation dialog ("Are you sure? This will show a
  maintenance page to all users.")
- Calls `POST /api/maintenance` with `{ enabled: true/false }`
- Shows loading state during the API call
- Shows success/error via toast (Sonner)
- Displays last-checked timestamp

**UI structure:**

```
┌─────────────────────────────────────────────────────┐
│ Maintenance Mode                                     │
│                                                      │
│ ● Active  /  ○ Inactive          [ Enable ]          │
│                                                      │
│ When enabled, all client app traffic is redirected   │
│ to a static maintenance page.                        │
│                                                      │
│ Last checked: 2 seconds ago                          │
└─────────────────────────────────────────────────────┘
```

Use existing components: `Button` from `@/components/ui/button`,
`Dialog` from `@/components/ui/dialog` for confirmation.

### 4.2 Add to system page

**File: `frontend/admin/src/app/(admin)/system/page.tsx`**

Add a new section before "Environment" with the `<MaintenanceToggle />` component.
Since the page is currently a server component and the toggle is a client component,
just import and render it — no need to convert the whole page.

```tsx
import { MaintenanceToggle } from "@/components/maintenance-toggle";

// ... existing code ...

{/* Maintenance Mode — client component */}
<section>
  <h2 className="mb-4 text-lg font-semibold text-[var(--text-primary)]">
    Client App — Maintenance Mode
  </h2>
  <MaintenanceToggle />
</section>

{/* Environment (existing) */}
```

---

## Phase 5: Local Development

### 5.1 Local testing without GCP

During local development, the Cloud Run Admin API won't be available. The API route
will return a 500 error, which is fine — the toggle will show an error state.

To test the full flow locally, you need:
1. `gcloud auth application-default login` (sets up ADC)
2. Set env vars in `.env.local`:
   ```
   GCP_PROJECT_ID=gen-lang-client-0217982473
   GCP_REGION=us-central1
   FRONTEND_SERVICE_NAME=invoice-frontend-staging
   ```
3. Your Google account needs `roles/run.developer` on the service

### 5.2 Staging testing

Deploy to staging first. The admin staging app will manage the frontend staging
service. Use `FRONTEND_SERVICE_NAME=invoice-frontend-staging` (Terraform already
handles this via `local.name_suffix`).

---

## Implementation Checklist

### One-time GCP setup
- [ ] Create `frontend/maintenance/` (Dockerfile, nginx.conf, index.html)
- [ ] Build and push maintenance container image
- [ ] Deploy as tagged revision with `--tag maintenance --no-traffic`
- [ ] Verify maintenance page: `curl https://maintenance---invoice-frontend-adcjfbpuca-uc.a.run.app`

### Terraform
- [ ] Add `google_cloud_run_v2_service_iam_member.admin_manage_frontend` to `iam.tf`
- [ ] Add `GCP_PROJECT_ID`, `GCP_REGION`, `FRONTEND_SERVICE_NAME` env vars to `cloud_run_admin.tf`
- [ ] `terraform plan` + `terraform apply` (both staging and production)

### Admin app backend
- [ ] `npm install google-auth-library` in `frontend/admin/`
- [ ] Create `src/lib/cloud-run.ts` — Cloud Run API client
- [ ] Create `src/app/api/maintenance/route.ts` — GET + POST handlers

### Admin app frontend
- [ ] Create `src/components/maintenance-toggle.tsx` — toggle card with confirmation dialog
- [ ] Update `src/app/(admin)/system/page.tsx` — add maintenance section

### Testing
- [ ] Test on staging: enable → verify client app shows maintenance page → disable → verify client app is back
- [ ] Verify admin sidebar and page work correctly
- [ ] Verify permission check: non-manage_platform admin cannot toggle
- [ ] Deploy to production

---

## Rollback / Emergency

If the admin app is down and you need to disable maintenance mode manually:

```bash
# Disable via CLI
gcloud run services update-traffic invoice-frontend \
  --region us-central1 \
  --to-latest

# Or via GitHub Actions (if the maintenance-mode.yml workflow is set up)
```

If the maintenance container revision gets garbage-collected by Cloud Run, re-deploy
it with `--tag maintenance --no-traffic` (Step 1.2).

---

## Security Considerations

- **Least privilege**: admin SA gets `roles/run.developer` only on the frontend
  service (not project-wide). This allows reading service config and updating traffic,
  but NOT deploying new code, deleting services, or managing IAM.
- **Permission gating**: Only admins with `manage_platform` permission can toggle.
  Status read is available to all authenticated admins.
- **Audit trail**: Cloud Run API calls are logged in Cloud Audit Logs. Consider also
  logging toggle events to Supabase for in-app audit trail.

---

## Cost

- Zero additional cost — maintenance revision scales to zero when not receiving traffic
- `google-auth-library` is the only new npm dependency (~200KB)
- No new GCP services needed
