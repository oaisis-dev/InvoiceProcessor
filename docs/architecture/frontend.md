# Frontend Architecture

> Technical reference for the Invoice Intelligence frontend. Target audience: engineers onboarding to the II codebase.

## Table of Contents

- [Overview](#overview)
- [App Router Structure](#app-router-structure)
- [Authentication Flow](#authentication-flow)
- [API Routes](#api-routes)
- [Component Architecture](#component-architecture)
- [State Management](#state-management)
- [User Flows](#user-flows)
- [Styling](#styling)
- [Type System](#type-system)
- [Key Design Decisions](#key-design-decisions)

---

## Overview

### Tech Stack

| Technology | Version | Purpose |
|---|---|---|
| Next.js (App Router) | 16.1.6 | Full-stack React framework, server components, API routes |
| React | 19.2.3 | UI rendering with server and client components |
| TypeScript | 5.x | Static typing across the entire frontend |
| Clerk | 6.37.3 | Authentication, user management, JWT issuance |
| Supabase | 2.95.3 | Database client (PostgreSQL), RLS-scoped queries |
| TanStack Table | 8.21.3 | Headless table primitives for data grids |
| Tailwind CSS | 4.x | Utility-first styling |
| Radix UI | Various | Accessible, unstyled headless component primitives |
| Motion (Framer) | 12.34.1 | Page transitions and micro-animations |
| ExcelJS | 4.4.0 | Server-side XLSX generation for invoice exports |
| react-pdf / pdfjs-dist | 10.3.0 / 5.4.296 | Client-side PDF rendering in the review view |
| Sonner | 2.0.7 | Toast notifications |
| Lucide React | 0.563.0 | Icon library |
| Vitest | 4.x | Unit and component testing |
| Playwright | 1.58.2 | End-to-end and smoke tests |

### Architectural Decisions

1. **Server Components by default.** Pages and data-fetching layouts are async Server Components. Client Components (`"use client"`) are used only where browser APIs, interactivity, or React state are required.
2. **API routes as a BFF layer.** All client-side mutations go through Next.js API routes (`/api/*`), not directly to Supabase. This keeps auth resolution, audit logging, and GCS/Pub/Sub integration server-side.
3. **Supabase RLS for multi-tenancy.** Every database query is scoped to the authenticated user's organization via Row Level Security. The Clerk JWT is passed as the Supabase `Authorization` header.
4. **No global client-side state store.** There is no Redux, Zustand, or React Context for application state. Data flows from Server Components as props; client components use local `useState` and custom hooks.

---

## App Router Structure

```
frontend/src/app/
├── layout.tsx                      # Root layout: fonts, metadata, <Providers>
├── providers.tsx                   # ClerkProvider, MotionConfig, Toaster
├── globals.css                     # Tailwind base + CSS custom properties
├── error.tsx                       # Global error boundary
├── not-found.tsx                   # Global 404 page
├── manifest.ts                     # PWA manifest
├── robots.ts                       # robots.txt generation
├── sitemap.ts                      # sitemap.xml generation
│
├── (auth)/                         # Route group: authentication pages
│   ├── layout.tsx                  # Centered auth layout with atmosphere effects
│   ├── sign-in/[[...sign-in]]/page.tsx   # Clerk <SignIn> with custom appearance
│   └── sign-up/[[...sign-up]]/page.tsx   # Clerk <SignUp> with custom appearance
│
├── (dashboard)/                    # Route group: authenticated dashboard
│   ├── layout.tsx                  # Sidebar + header + page transition wrapper
│   ├── page.tsx                    # Dashboard (stats, recent invoices, quick actions)
│   ├── loading.tsx                 # Dashboard loading skeleton
│   ├── error.tsx                   # Dashboard error boundary
│   │
│   ├── upload/
│   │   ├── page.tsx                # Upload page (Server Component wrapper)
│   │   ├── upload-section.tsx      # Upload dropzone + progress tracking (Client)
│   │   └── loading.tsx
│   │
│   ├── invoices/
│   │   ├── page.tsx                # Invoice list with filters, pagination (Server)
│   │   ├── columns.tsx             # TanStack Table column definitions
│   │   ├── invoices-table.tsx      # Table component
│   │   ├── invoices-pagination.tsx # Pagination controls (Client)
│   │   ├── loading.tsx
│   │   ├── error.tsx
│   │   └── [id]/
│   │       ├── page.tsx            # Invoice detail/review page (Server)
│   │       ├── review-client.tsx   # Interactive review UI (Client)
│   │       ├── loading.tsx
│   │       ├── error.tsx
│   │       └── not-found.tsx
│   │
│   ├── email-inbox/
│   │   ├── page.tsx                # Email ingestion list (Server)
│   │   ├── loading.tsx
│   │   └── error.tsx
│   │
│   ├── history/
│   │   ├── page.tsx                # Processing job history (Server)
│   │   ├── pagination-client.tsx   # Pagination (Client)
│   │   ├── status-filter-client.tsx # Status filter (Client)
│   │   └── loading.tsx
│   │
│   └── settings/
│       ├── layout.tsx              # Settings sub-navigation
│       ├── page.tsx                # General settings (Server)
│       ├── settings-form.tsx       # Organization settings form (Client)
│       ├── settings-nav.tsx        # Settings sidebar navigation
│       ├── loading.tsx
│       └── vendor-rules/
│           ├── page.tsx            # Vendor rules list (Server)
│           ├── vendor-rules-client.tsx  # CRUD for vendor rules (Client)
│           └── loading.tsx
│
└── api/                            # API route handlers (all server-side)
    ├── invoices/
    │   ├── upload/route.ts         # POST: multipart file upload
    │   ├── export-by-category/route.ts  # POST: bulk category XLSX export
    │   └── [id]/
    │       ├── route.ts            # PUT: edit invoice, DELETE: delete invoice
    │       ├── status/route.ts     # GET: polling endpoint for processing status
    │       ├── history/route.ts    # GET: audit log timeline for an invoice
    │       ├── pdf/route.ts        # GET: proxy PDF from GCS
    │       ├── approve/route.ts    # POST: approve invoice
    │       ├── export/route.ts     # POST: export single invoice to XLSX
    │       ├── retry/route.ts      # POST: reprocess a failed invoice
    │       ├── check-duplicate/route.ts     # POST: on-demand duplicate check
    │       └── resolve-duplicate/route.ts   # PATCH: dismiss or confirm duplicate
    ├── settings/
    │   ├── route.ts                # GET/PUT: organization settings
    │   └── vendor-rules/
    │       ├── route.ts            # Re-exports from /api/vendor-rules/
    │       └── [id]/route.ts       # Re-exports from /api/vendor-rules/[id]/
    ├── vendor-rules/
    │   ├── route.ts                # GET: list, POST: create vendor rule
    │   └── [id]/route.ts           # PUT: update, DELETE: delete vendor rule
    └── webhooks/
        └── clerk/route.ts          # POST: Clerk user lifecycle webhooks
```

### Route Groups

The app uses two **route groups** (parenthesized directories that do not affect the URL path):

| Group | URL Prefix | Layout | Purpose |
|---|---|---|---|
| `(auth)` | `/sign-in`, `/sign-up` | Centered, unauthed | Clerk-managed authentication pages |
| `(dashboard)` | `/`, `/invoices`, `/upload`, etc. | Sidebar + header | All authenticated application pages |

### Loading and Error Boundaries

Every route segment provides:
- **`loading.tsx`** -- Skeleton UI shown during server-side data fetching (uses `<Skeleton>` components).
- **`error.tsx`** -- Error boundary with retry functionality (uses `<ErrorFallback>`).
- **`not-found.tsx`** -- Where applicable (e.g., `/invoices/[id]` for invalid UUIDs).

---

## Authentication Flow

### Architecture

```
Browser                    Middleware              API Route / Server Component
   │                           │                              │
   │  ── request ──>           │                              │
   │                    clerkMiddleware()                      │
   │                    isPublicRoute()?                       │
   │                      ├── yes: pass through                │
   │                      └── no: auth.protect()               │
   │                           │ (redirect to /sign-in if no session)
   │                           │                              │
   │                           │  ── forward ──>              │
   │                           │                    requireAuthContext()
   │                           │                      ├── auth() -> Clerk userId
   │                           │                      ├── getToken({template:"supabase"})
   │                           │                      ├── createServerClient(token)
   │                           │                      ├── lookup users table by Clerk ID
   │                           │                      └── return AuthContext {
   │                           │                            clerkUserId, appUserId,
   │                           │                            orgId, role, locationId,
   │                           │                            supabase (RLS-scoped)
   │                           │                          }
```

### Components

**1. Middleware** (`frontend/src/middleware.ts`)

```typescript
const isPublicRoute = createRouteMatcher([
  "/sign-in(.*)",
  "/sign-up(.*)",
  "/api/webhooks(.*)",
]);

export default clerkMiddleware(async (auth, request) => {
  if (!isPublicRoute(request)) {
    await auth.protect();
  }
});
```

Routes matching `/sign-in`, `/sign-up`, or `/api/webhooks` are public. All other routes require a valid Clerk session. Unauthenticated requests are redirected to `/sign-in`.

**2. Providers** (`frontend/src/app/providers.tsx`)

The root `<Providers>` component wraps the entire app in:
- `<ClerkProvider>` -- Session management, auth hooks, JWT refresh
- `<MotionConfig>` + `<LazyMotion>` -- Animation configuration with `reducedMotion: "user"` for accessibility
- `<Toaster>` -- Sonner toast notification container

**3. Auth Context Resolution** (`frontend/src/lib/authz.ts`)

The `requireAuthContext()` function is called at the top of every API route and returns an `AuthContext`:

```typescript
type AuthContext = {
  clerkUserId: string;   // Clerk's user ID
  appUserId: string;     // Internal users table ID
  orgId: string;         // Organization scope
  role: UserRole;        // "admin" | "manager" | "staff"
  locationId: string | null;  // Location scope (null for admins)
  supabase: SupabaseClient;   // RLS-scoped database client
};
```

The lookup maps Clerk IDs to the internal `users` table using three columns: `external_id`, `clerk_dev_id`, `clerk_prod_id` (supporting both dev and prod Clerk environments).

**4. Supabase JWT Integration** (`frontend/src/lib/supabase/server.ts`)

Server Components and API routes create an authenticated Supabase client by passing the Clerk session JWT:

```typescript
const token = await getToken({ template: "supabase" });
return createClient(url, anonKey, {
  global: { headers: { Authorization: `Bearer ${token}` } }
});
```

This JWT enables Supabase RLS policies to verify the requesting user's organization and enforce row-level access.

**5. Role-Based Access Control**

Authorization is enforced in API routes via helper functions:

| Function | Purpose |
|---|---|
| `assertRole(context, ["admin", "manager"])` | Rejects requests from users without the required role |
| `assertLocationAccess(context, targetLocationId)` | Ensures non-admin users can only access their assigned location |
| `isAdmin(context)`, `isManager(context)` | Boolean role checks |

**6. Clerk Webhooks** (`frontend/src/app/api/webhooks/clerk/route.ts`)

Clerk fires webhooks on user lifecycle events (`user.created`, `user.updated`, `user.deleted`). The webhook handler:
- Verifies the webhook signature against configured secrets (supports dev/prod environments)
- Links new Clerk users to pre-created rows in the `users` table (invite-only system)
- Updates display names and emails on user updates
- Soft-deactivates users on deletion (`is_active: false`)

---

## API Routes

All API routes follow a consistent pattern:
1. Call `requireAuthContext()` to authenticate and get the org-scoped context
2. Validate request body/params
3. Check role-based permissions where needed
4. Execute database operations via the RLS-scoped Supabase client
5. Write to the audit log for significant mutations
6. Call `revalidatePath()` to bust Server Component caches
7. Return JSON response

### Invoice Routes

| Route | Method | Purpose | Auth |
|---|---|---|---|
| `/api/invoices/upload` | POST | Upload PDFs (multipart), hash-based dedup, GCS upload, Pub/Sub publish | Any authenticated user |
| `/api/invoices/[id]` | PUT | Edit invoice metadata and line items (vendor, number, date, total, line items) | Any auth; editable statuses only |
| `/api/invoices/[id]` | DELETE | Permanently delete invoice + GCS file | admin, manager |
| `/api/invoices/[id]/status` | GET | Lightweight polling endpoint (status, progress, stage, error) | Any authenticated user |
| `/api/invoices/[id]/history` | GET | Audit log timeline with actor names | Any authenticated user |
| `/api/invoices/[id]/pdf` | GET | Proxy PDF download from GCS with 1-hour cache | Any authenticated user |
| `/api/invoices/[id]/approve` | POST | Transition: `ready_for_review` -> `approved` | admin, manager |
| `/api/invoices/[id]/export` | POST | Generate XLSX, transition: `approved` -> `exported`, return file | admin, manager |
| `/api/invoices/[id]/retry` | POST | Reset invoice to `queued`, clear all extracted data, republish to Pub/Sub | admin, manager |
| `/api/invoices/[id]/check-duplicate` | POST | On-demand duplicate check using advisory locks + vendor/invoice# matching | Any authenticated user |
| `/api/invoices/[id]/resolve-duplicate` | PATCH | Dismiss or confirm duplicate (confirm = cancel invoice) | admin, manager |
| `/api/invoices/export-by-category` | POST | Bulk export: line items grouped by category across filtered invoices | admin, manager |

### Settings Routes

| Route | Method | Purpose | Auth |
|---|---|---|---|
| `/api/settings` | GET | Organization settings + locations | Any authenticated user |
| `/api/settings` | PUT | Update org name, export settings, notifications, export routing | admin only |
| `/api/settings/vendor-rules` | GET | List all vendor rules for the org | Any authenticated user |
| `/api/settings/vendor-rules` | POST | Create a new vendor rule | admin only |
| `/api/settings/vendor-rules/[id]` | PUT | Update a vendor rule | admin only |
| `/api/settings/vendor-rules/[id]` | DELETE | Delete a vendor rule | admin only |

### Webhook Routes

| Route | Method | Purpose | Auth |
|---|---|---|---|
| `/api/webhooks/clerk` | POST | Clerk user lifecycle events (create, update, delete) | Webhook signature verification |

### Upload Route Detail

The upload route (`/api/invoices/upload`) implements a multi-step pipeline per file:

1. **Validate** -- Check MIME type (PDF, PNG, JPG, TIFF), file size (max 10 MB), file count (max 20)
2. **Hash** -- SHA-256 hash for deduplication within a 72-hour window
3. **Dedup check** -- Query Supabase for matching hash within org + location
4. **Upload to GCS** -- Store at `invoices/{uuid}/{filename}`
5. **Create invoice record** -- Insert into `invoices` table (status: `queued`)
6. **Create processing job** -- Insert into `processing_jobs` table
7. **Publish to Pub/Sub** -- Trigger the processing worker
8. **Audit log** -- Record the upload event

Each file is processed independently; partial failures are reported per-file in the response.

---

## Component Architecture

### Component Locations

```
frontend/src/components/
├── ui/                          # Shared primitive UI components (shadcn/ui)
│   ├── button.tsx, input.tsx, label.tsx, select.tsx, switch.tsx
│   ├── card.tsx, glass-card.tsx, skeleton.tsx, separator.tsx
│   ├── table.tsx, data-table.tsx, clickable-table-row.tsx
│   ├── dialog.tsx, alert-dialog.tsx, sheet.tsx
│   ├── badge.tsx, status-badge.tsx, confidence-badge.tsx
│   ├── sidebar.tsx, tooltip.tsx, toggle-group.tsx
│   ├── page-transition.tsx, section-reveal.tsx, motion-primitives.tsx
│   └── shadow-input.tsx, technical-details.tsx
│
├── app-sidebar.tsx              # Main navigation sidebar
├── app-header.tsx               # Top header with user menu
├── dashboard-header.tsx         # Dashboard-specific header wrapper
│
├── invoice-metadata-form.tsx    # Editable invoice header fields (review page)
├── line-items-table.tsx         # Editable line items grid (review page)
├── invoice-actions-bar.tsx      # Approve/Export/Retry/Delete action buttons
├── invoice-processing-state.tsx # Progress indicator during processing
├── invoice-history-timeline.tsx # Audit log timeline for an invoice
├── invoice-filters.tsx          # Filter bar for invoice list page
│
├── pdf-viewer.tsx               # react-pdf based PDF renderer
├── upload-progress-card.tsx     # Per-file upload progress indicator
├── confidence-indicator.tsx     # Visual confidence level display
├── source-badge.tsx             # "Web Upload" / "Email" badge
├── back-button.tsx              # Navigation back button
├── empty-state.tsx              # Reusable empty state with icon + CTA
├── error-fallback.tsx           # Error boundary fallback UI
├── pagination.tsx               # Shared pagination controls
│
├── duplicate-warning-banner.tsx # Banner for suspected duplicate invoices
├── email-context-banner.tsx     # Banner showing email source metadata
├── non-invoice-banner.tsx       # Banner for non-invoice document detection
├── total-mismatch-banner.tsx    # Banner for line item total mismatch
├── validation-errors-banner.tsx # Banner for validation warnings
├── review-recommendations.tsx   # Dashboard: duplicates + mismatches needing attention
│
├── email-inbox-client.tsx       # Email ingestion list (Client Component)
├── email-ingestion-row.tsx      # Single email row
├── email-ingestion-status.tsx   # Email polling status summary
└── email-status-badge.tsx       # Email status indicator
```

### Composition Patterns

**Server/Client Component Split**

Each page follows a consistent pattern: the **page component** is a Server Component that fetches data, and interactive sections are extracted into **Client Components** passed data as props.

```
InvoiceReviewPage (Server)
  ├── getInvoiceById()              # Server-side data fetch
  ├── <BackButton />                # Client
  ├── <StatusBadge />               # Server (stateless)
  ├── <InvoiceReviewClient />       # Client (all interactivity)
  │   ├── <InvoiceActionsBar />     # Client
  │   ├── <PdfViewer />             # Client (react-pdf)
  │   ├── <InvoiceMetadataForm />   # Client
  │   ├── <LineItemsTable />        # Client
  │   ├── <DuplicateWarningBanner />
  │   ├── <TotalMismatchBanner />
  │   └── <ValidationErrorsBanner />
  └── <InvoiceHistoryTimeline />    # Server (fetches own data)
```

**GlassCard System**

The application uses a custom `GlassCard` component system (glassmorphism-inspired) as the primary container:

```tsx
<GlassCard>
  <GlassCardHeader>...</GlassCardHeader>
  <GlassCardContent>...</GlassCardContent>
</GlassCard>
```

**SectionReveal Animation**

Page sections are wrapped in `<SectionReveal delay={n}>` to create staggered entrance animations using Framer Motion. Each section has an incremental delay for a cascading effect.

---

## State Management

### Data Fetching Strategy

| Context | Pattern | Location |
|---|---|---|
| Page-level data | `async` Server Component with direct Supabase query | `frontend/src/lib/queries/*.ts` |
| Client mutations | `fetch()` to Next.js API routes via typed client functions | `frontend/src/lib/api-client.ts` |
| Processing status | Polling via `useInvoicePolling` hook | `frontend/src/hooks/use-invoice-polling.ts` |
| Upload progress | Polling via `useEffect` + `setInterval` in `UploadSection` | `frontend/src/app/(dashboard)/upload/upload-section.tsx` |
| Form state | Local `useState` in Client Components | Various `*-form.tsx` and `*-client.tsx` |

### Server-Side Data Layer

All read queries live in `frontend/src/lib/queries/`:

| Module | Key Functions |
|---|---|
| `invoices.ts` | `getDashboardStats()`, `getInvoices(filters)`, `getInvoiceById(id)`, `getRecentInvoices(limit)`, `getReviewRecommendations()` |
| `settings.ts` | `getOrgSettingsBundle()`, `getOrgSettings()`, `getVendorRules()` |
| `email-inbox.ts` | `getEmailIngestions(filters)`, `getEmailIngestionById(id)` |
| `processing-history.ts` | `getProcessingHistory(filters)` |
| `users.ts` | User lookups for audit display |

These functions create a Supabase server client (with Clerk JWT) and return typed results. RLS ensures org scoping.

### Client-Side Mutation Layer

`frontend/src/lib/api-client.ts` exports typed mutation functions that call the Next.js API routes:

```typescript
uploadInvoices(files, fileIds)      -> UploadResult
getInvoiceStatus(id)                -> InvoiceStatusPayload
approveInvoice(id)                  -> void
exportInvoice(id)                   -> Blob
retryInvoice(id)                    -> void
deleteInvoice(id)                   -> void
updateInvoice(id, data)             -> Invoice
exportByCategory(filters)           -> Blob
checkDuplicate(id)                  -> { duplicate_status, match_count }
resolveDuplicate(id, action)        -> void
updateOrgSettings(data)             -> SettingsPayload
createVendorRule(data)              -> VendorRule
updateVendorRule(id, data)          -> VendorRule
deleteVendorRule(id)                -> void
```

All functions use a shared `handleResponse<T>()` helper that:
- Throws `ApiError` for non-2xx responses with parsed error messages
- Handles `204 No Content` responses
- Returns typed JSON for success responses

### Custom Hooks

| Hook | File | Purpose |
|---|---|---|
| `useInvoicePolling` | `hooks/use-invoice-polling.ts` | Poll `/api/invoices/[id]/status` every 3s while invoice is in non-terminal state; fires `onComplete` callback when terminal |
| `useSupabaseClient` | `lib/supabase/client.ts` | Creates a Supabase client authenticated with the Clerk session JWT for client-side use |
| `useMobile` | `hooks/use-mobile.ts` | Responsive breakpoint detection |
| `usePolling` | `hooks/use-polling.ts` | Generic polling abstraction |
| `useInvoiceProgress` | `hooks/use-invoice-progress.ts` | Progress bar computation |
| `useNewInvoices` | `hooks/use-new-invoices.ts` | Detect newly created invoices |
| `useEmailIngestions` | `hooks/use-email-ingestions.ts` | Email ingestion data hook |

### Cache Invalidation

Server Component caches are invalidated via `revalidatePath()` in API routes. After any mutation that changes invoice or settings data:

```typescript
revalidatePath("/invoices");  // Invoice list page
revalidatePath("/");          // Dashboard page
```

This ensures that navigating back to these pages after a mutation shows fresh data.

---

## User Flows

### 1. Upload Flow

**Entry:** `/upload` page

**Step-by-step:**

1. **File selection** -- User drags files onto the drop zone or clicks "Browse Files". The `UploadSection` client component validates each file client-side (type: PDF/PNG/JPG/TIFF, size: max 10 MB, count: max 20).

2. **Queue display** -- Valid files appear in a queue list with file names and sizes. Invalid files appear with red error indicators. Users can remove individual files.

3. **Upload initiation** -- User clicks "Upload N Files". The component calls `uploadInvoices()` from `api-client.ts`, which sends a `multipart/form-data` POST to `/api/invoices/upload`.

4. **Server-side processing** -- The API route:
   - Hashes each file (SHA-256) for deduplication
   - Checks for duplicates within a 72-hour window
   - Uploads to Google Cloud Storage
   - Creates invoice + processing_jobs records
   - Publishes to Pub/Sub
   - Returns per-file results (queued / skipped_duplicate / failed)

5. **Progress tracking** -- For each queued invoice, the component starts polling `GET /api/invoices/[id]/status` every 2 seconds. The `UploadProgressCard` component shows:
   - File name
   - Current status (queued -> processing -> ready_for_review)
   - Processing stage description (e.g., "Scanning document text with OCR...")
   - Progress bar (0-100%)

6. **Completion** -- Polling stops when the status reaches a terminal state. Toast notifications summarize results. Each upload card has an "Open Invoice" link.

7. **Email ingestion section** -- Below the upload form, a `Suspense`-wrapped Server Component shows recent email ingestion activity (emails received, attachment counts, processing status).

### 2. Review/Edit Flow

**Entry:** `/invoices/[id]` page

**Step-by-step:**

1. **Data loading** -- The Server Component calls `getInvoiceById(id)`, which fetches the invoice, line items, duplicate group members, and email context (for email-sourced invoices) in parallel.

2. **Processing state** -- If the invoice is still processing (`uploaded`, `queued`, `processing`), the `InvoiceProcessingState` component is shown instead of the review UI. The `useInvoicePolling` hook polls every 3 seconds and triggers `router.refresh()` when processing completes.

3. **Review layout** -- For reviewable invoices (`ready_for_review`, `approved`, `exported`), a two-column layout displays:
   - **Left column:** `PdfViewer` with sticky positioning (rendered via react-pdf)
   - **Right column:** `InvoiceMetadataForm` (vendor, number, date, total) + `LineItemsTable` (editable grid of line items)

4. **Contextual banners** -- Above the two-column layout, banners appear conditionally:
   - `NonInvoiceBanner` -- When the AI detected the document is not an invoice (with override option)
   - `DuplicateWarningBanner` -- For suspected duplicates (with dismiss/confirm actions)
   - `EmailContextBanner` -- For email-sourced invoices (shows sender, subject, received time)
   - `ValidationErrorsBanner` -- For missing required fields (reactively hides as user fills them in)
   - `TotalMismatchBanner` -- When line item totals don't match the invoice total (auto-resolves on edit)

5. **Editing** -- All edits happen in local state within `InvoiceReviewClient`. A save bar shows "Unsaved changes" status. User clicks "Save Changes" to persist via `PUT /api/invoices/[id]`. The API route handles line item diffing (insert/update/delete) and recomputes the mismatch flag.

6. **Approval** -- The `InvoiceActionsBar` provides an "Approve" button (visible for `ready_for_review` status, admin/manager only). Calls `POST /api/invoices/[id]/approve`.

7. **History timeline** -- Below the review UI, the `InvoiceHistoryTimeline` Server Component displays the full audit log with actor names and timestamps.

### 3. Export Flow

**Entry:** "Export" button on the invoice detail page (`/invoices/[id]`) or bulk export from the invoices list page.

**Single invoice export:**

1. User clicks "Export" on an approved invoice in the `InvoiceActionsBar`.
2. Client calls `exportInvoice(id)` from `api-client.ts`, which POSTs to `/api/invoices/[id]/export`.
3. The API route:
   - Verifies the invoice is `approved` or `exported` (re-export allowed)
   - Loads organization export routing settings
   - Resolves the export destination (org-wide default or per-location override)
   - Updates invoice status to `exported` with export metadata
   - Generates an XLSX file via `generateInvoiceXlsx()` (ExcelJS)
   - Returns the file as a binary response with `Content-Disposition: attachment`
4. The browser triggers a file download.

**Bulk category export:**

1. From the invoices list page, user clicks a category export button.
2. Client calls `exportByCategory(filters)` with the current filter state.
3. The API route fetches all matching invoices and their line items (batched in groups of 300).
4. Generates an XLSX with line items grouped by category via `generateCategoryXlsx()`.
5. Returns the file for download.

---

## Styling

### Approach

The application uses **Tailwind CSS v4** with **CSS custom properties** for theming and **shadcn/ui** component patterns built on **Radix UI** primitives.

### Design Token System

Colors and radii are defined as CSS custom properties in `globals.css`, referenced throughout with `var(--token-name)`:

| Token Pattern | Examples | Purpose |
|---|---|---|
| `--primary`, `--primary-05`, `--primary-10` | Brand green with opacity variants | Primary actions, active states |
| `--text-primary`, `--text-secondary` | Foreground colors | Text hierarchy |
| `--bg-page`, `--bg-input` | Background colors | Surface hierarchy |
| `--border-input`, `--border-glass`, `--border-table` | Border colors | Component boundaries |
| `--radius-sm`, `--radius-md` | Border radii | Consistent rounding |
| `--shadow-button`, `--shadow-card` | Box shadows | Elevation system |
| `--error`, `--error-10` | Error red with opacity variant | Error states |

### Theme Support

The application supports light and dark themes via `prefers-color-scheme` media queries in the `<meta name="theme-color">` viewport export and CSS custom properties.

### Typography

The application uses a locally-loaded **Inter** font (400, 500, 600 weights) via `next/font/local`, applied as the `--font-inter` CSS variable.

### Component Styling Patterns

- **Utility-first Tailwind classes** for layout, spacing, typography
- **CSS variables** (`var(--token)`) for design tokens within Tailwind classes
- **`cn()` helper** (`lib/utils.ts`) combining `clsx` + `tailwind-merge` for conditional class composition
- **`class-variance-authority`** (CVA) for component variant definitions (buttons, badges, etc.)
- **Glassmorphism cards** (`GlassCard`) as the primary container element

### Animation

- **Motion (Framer Motion)** handles page transitions (`PageTransition`) and section entrance animations (`SectionReveal`)
- **`tw-animate-css`** provides Tailwind-compatible animation utilities
- **`reducedMotion: "user"`** respects the user's motion preference for accessibility

### Accessibility

- Skip-to-content link in root layout
- `aria-hidden="true"` on decorative icons
- `aria-label` on interactive elements without visible text
- Radix UI primitives provide built-in keyboard navigation and screen reader support
- `jest-axe` used for automated accessibility testing

---

## Type System

### Type Architecture

```
frontend/src/types/
├── database.ts         # Database row types matching Supabase/Postgres schema
├── contracts.ts        # Re-exports from api-contracts.ts with canonical names
└── api-contracts.ts    # Auto-generated OpenAPI types (do not edit manually)
```

### Database Types (`frontend/src/types/database.ts`)

This is the primary type source. Types mirror the Postgres schema exactly:

**Enum union types:**
- `InvoiceStatus` -- `"uploaded" | "queued" | "processing" | "ready_for_review" | "failed" | "cancelled" | "approved" | "exported"`
- `ProcessingStage` -- `"rotate_pdf" | "ocr" | "extraction" | "verification" | "duplicate_check" | "validation" | "classification"`
- `DuplicateStatus` -- `"unchecked" | "none" | "suspected" | "confirmed_duplicate" | "dismissed"`
- `UserRole` -- `"admin" | "manager" | "staff"`
- `InvoiceSource` -- `"web_upload" | "email"`

**Row types:** `Organization`, `Location`, `User`, `Invoice`, `InvoiceLineItem`, `VendorRule`, `ProcessingJob`, `AuditLog`, `EmailIngestion`, `EmailAttachment`

**Composite types:** `InvoiceWithLineItems`, `ProcessingJobWithInvoice`, `EmailIngestionWithAttachments`, `DuplicateGroupMember`, `InvoiceHistoryEntry`

**Filter types:** `InvoiceFilters`, `ProcessingHistoryFilters`, `EmailIngestionFilters`

**Dashboard:** `DashboardStats` (UI-facing shape with field names matching dashboard cards)

### API Contract Types (`frontend/src/types/api-contracts.ts`)

Auto-generated by `openapi-typescript` from the FastAPI backend's OpenAPI spec. Contains typed path/operation/schema definitions. Used primarily through `contracts.ts` re-exports.

### Patterns

- **Nullable fields use `T | null`** (not `undefined`) to match Postgres semantics
- **JSON columns use `Record<string, unknown>`** for maximum flexibility
- **Composite types extend base row types** using TypeScript intersection (`&`)
- **Filter types use optional properties** with defaults applied in query functions
- **No runtime type validation** on the frontend -- types are compile-time only. The API layer validates input.

---

## Key Design Decisions

### 1. Server Components for Data Fetching

All page-level data fetching happens in Server Components, eliminating client-side loading states for initial page loads. This provides:
- Zero-waterfall data fetching with `Promise.all()`
- No client-side state management libraries needed
- Automatic request deduplication via React's `cache()` function

### 2. BFF Pattern with API Routes

Client mutations never hit Supabase directly. The Next.js API routes serve as a Backend-for-Frontend layer that:
- Resolves auth context (Clerk -> Supabase JWT)
- Enforces RBAC (role checks, location scoping)
- Writes audit logs for every significant mutation
- Integrates with GCS and Pub/Sub (server-only SDKs)
- Calls `revalidatePath()` to bust server component caches

### 3. Polling for Real-Time Updates

The system uses polling (not WebSockets or SSE) for processing status updates:
- `useInvoicePolling` -- 3-second intervals on the review page
- Upload section -- 2-second intervals during active uploads
- Polling stops automatically when a terminal status is reached
- This approach is simpler and more resilient than persistent connections for the relatively short processing window (typically 30-90 seconds)

### 4. Invite-Only User Model

Users are pre-created in the database by an admin. When they sign up via Clerk, the webhook handler links their Clerk identity to the existing user row. This means:
- No self-registration
- Organization and location assignment happen before the user ever logs in
- The `requireAuthContext()` function returns `ACCESS_NOT_PROVISIONED` for Clerk users without a matching database row

### 5. Hash-Based Upload Deduplication

Uploads are deduplicated at the API layer using SHA-256 file hashes within a 72-hour rolling window per org/location. This prevents:
- Accidental double uploads
- Email re-processing of already-ingested attachments
- The dedup check runs before GCS upload to minimize wasted storage

### 6. Audit Trail

Every mutation writes to the `audit_logs` table via `writeAuditLog()`. This is not optional -- audit logging uses the admin Supabase client (bypasses RLS) to ensure logs are always written regardless of the user's permissions. Logged actions include: upload, correction, approval, export, deletion, settings changes, and vendor rule CRUD.

### 7. Mismatch Detection

The `computeMismatchDetails()` function in `frontend/src/lib/mismatch.ts` implements client-side total mismatch detection that mirrors the backend's `ValidateStep`. The formula accounts for line item extended prices, per-line tax amounts, and header-level charges (tax, freight, shipping, discount) with penny tolerance. This enables the review UI to reactively show/hide the mismatch banner as users edit line items.

### 8. Export Routing

Organizations can configure export destinations at two levels:
- **Org-wide default** -- A single destination for all locations
- **Per-location overrides** -- Location-specific destinations with fallback to the org default

This is configured in the settings page and resolved at export time by `resolveExportDestination()` in `frontend/src/lib/settings/export-routing.ts`.
