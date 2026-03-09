# Database & Data Model

Technical reference for the Invoice Intelligence PostgreSQL schema, multi-tenancy model, Row-Level Security policies, migration strategy, and repository patterns.

**Last updated:** 2026-03-09

---

## Table of Contents

1. [Overview](#overview)
2. [Entity Relationship Model](#entity-relationship-model)
3. [Table Schemas](#table-schemas)
4. [Multi-Tenancy Model](#multi-tenancy-model)
5. [Row-Level Security (RLS)](#row-level-security-rls)
6. [Invoice Status State Machine](#invoice-status-state-machine)
7. [Repository Pattern](#repository-pattern)
8. [Migration Strategy](#migration-strategy)
9. [Audit Logging](#audit-logging)
10. [Indexing Strategy](#indexing-strategy)
11. [Key Design Decisions](#key-design-decisions)

---

## Overview

| Property | Value |
|----------|-------|
| **Database engine** | PostgreSQL 15 (via Supabase) |
| **Hosting** | Supabase managed platform |
| **Schema** | `public` (single schema) |
| **Extensions** | `pgcrypto` (UUID generation via `gen_random_uuid()`) |
| **Primary keys** | UUID v4 on all tables |
| **Timestamps** | `TIMESTAMPTZ` (UTC), auto-managed via triggers |
| **Multi-tenancy** | Row-Level Security (RLS) with `org_id` scoping + location-level isolation |
| **Auth integration** | Clerk JWTs with `org_id` and `sub` claims, resolved by RLS helper functions |

### Connection Patterns

The system connects to Supabase PostgreSQL through two distinct paths:

**Frontend (Next.js):** Uses the Supabase JS client with the `anon` key. The Clerk JWT is passed through `request.jwt.claims`, and RLS policies enforce tenant isolation at the database layer. No explicit `org_id` filters are needed in application queries.

```
Frontend -> Supabase JS Client (anon key) -> PostgREST -> PostgreSQL (RLS enforced)
```

**Workers (Python/FastAPI):** Use the Supabase Python client with the `service_role` key, which bypasses RLS. Workers operate on specific invoice IDs received from Pub/Sub messages, so they filter explicitly by primary key. The service role connection is managed by `SupabaseClientManager` (see `/workers/src/repositories/base.py`).

```
Worker -> Supabase Python Client (service_role key) -> PostgREST -> PostgreSQL (RLS bypassed)
```

### Environment Variables

| Variable | Used by | Purpose |
|----------|---------|---------|
| `NEXT_PUBLIC_SUPABASE_URL` | Frontend | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Frontend | Public anon key (RLS-enforced) |
| `SUPABASE_SERVICE_ROLE_KEY` | Frontend, Workers | Admin key (bypasses RLS) |
| `SUPABASE_URL` | Workers | Supabase project URL |

---

## Entity Relationship Model

```
                         ┌─────────────────────┐
                         │   organizations      │
                         │─────────────────────│
                         │ PK  id (UUID)        │
                         │     name             │
                         │     slug (UNIQUE)     │
                         │     settings (JSONB)  │
                         └──────┬──────┬────────┘
                                │      │
                 ┌──────────────┘      └──────────────────┐
                 │                                         │
                 ▼                                         ▼
  ┌──────────────────────────┐              ┌──────────────────────────┐
  │   locations              │              │   users                  │
  │──────────────────────────│              │──────────────────────────│
  │ PK  id (UUID)            │              │ PK  id (UUID)            │
  │ FK  org_id → orgs        │◀─ ─ ─ ─ ─ ─ │ FK  org_id → orgs        │
  │     name                 │              │ FK  location_id → locs   │
  │     intake_email         │              │     external_id (UNIQUE)  │
  │     intake_enabled       │              │     clerk_dev_id          │
  │     is_active            │              │     clerk_prod_id         │
  └──────┬──────────┬────────┘              │     role (admin/mgr/staff)│
         │          │                       └──────────────────────────┘
         │          │                                    │
         │          │                          ┌─────────┘
         │          │                          ▼ (uploaded_by / approved_by)
         │          │       ┌──────────────────────────────────────┐
         │          │       │   invoices                           │
         │          │       │──────────────────────────────────────│
         │          │       │ PK  id (UUID)                        │
         │          └──────▶│ FK  org_id → orgs                    │
         │                  │ FK  location_id → locations           │
         │                  │ FK  uploaded_by → users               │
         │                  │ FK  approved_by → users               │
         │                  │ FK  duplicate_of → invoices (self)    │
         │                  │     status, processing_stage          │
         │                  │     source, vendor_name               │
         │                  │     invoice_number, invoice_date      │
         │                  │     total_amount, progress            │
         │                  │     duplicate_status, duplicate_group_id │
         │                  │     file_hash, is_non_invoice         │
         │                  │     has_total_mismatch                │
         │                  │     metadata (JSONB)                  │
         │                  │     confidence_scores (JSONB)         │
         │                  └──┬──────────────┬────────────────────┘
         │                     │              │
         │          ┌──────────┘              └──────────┐
         │          ▼                                    ▼
         │  ┌───────────────────────┐     ┌────────────────────────┐
         │  │ invoice_line_items    │     │ processing_jobs        │
         │  │───────────────────────│     │────────────────────────│
         │  │ PK  id (UUID)         │     │ PK  id (UUID)          │
         │  │ FK  invoice_id → inv  │     │ FK  invoice_id → inv   │
         │  │     sort_order        │     │     attempt             │
         │  │     quantity, unit    │     │     status, stage       │
         │  │     description       │     │     started_at          │
         │  │     unit_price        │     │     completed_at        │
         │  │     extended_price    │     │     error_message       │
         │  │     tax_amount        │     │     metadata (JSONB)    │
         │  │     category          │     └────────────────────────┘
         │  │     account, sub_acct │
         │  │     extra (JSONB)     │
         │  └───────────────────────┘
         │
         │       ┌────────────────────────────┐
         │       │   vendor_rules             │
         │       │────────────────────────────│
         │       │ PK  id (UUID)              │
         │       │ FK  org_id → orgs          │
         │       │     vendor_name            │
         │       │     is_active              │
         │       │     field_mappings (JSONB)  │
         │       │     category_overrides (JSONB)│
         │       │     approved_emails (TEXT[])│
         │       └────────────────────────────┘
         │
         ▼
  ┌──────────────────────────┐        ┌────────────────────────────┐
  │   email_ingestions       │        │   email_attachments        │
  │──────────────────────────│        │────────────────────────────│
  │ PK  id (UUID)            │───────▶│ PK  id (UUID)              │
  │ FK  org_id → orgs        │        │ FK  email_ingestion_id     │
  │ FK  location_id → locs   │        │ FK  invoice_id → invoices  │
  │     message_id           │        │     filename               │
  │     from_email           │        │     status                 │
  │     subject, status      │        │     stored_path            │
  │     attachment_count     │        │     error_message          │
  └──────────────────────────┘        └────────────────────────────┘

  ┌────────────────────────────┐
  │   audit_logs               │
  │────────────────────────────│
  │ PK  id (UUID)              │
  │ FK  org_id → orgs          │
  │ FK  user_id → users        │
  │     action                 │
  │     resource_type          │
  │     resource_id            │
  │     changes (JSONB)        │
  │     ip_address (INET)      │
  └────────────────────────────┘
```

---

## Table Schemas

### `organizations`

The root tenant entity. Every row in the system traces back to an organization.

| Column | Type | Nullable | Default | Constraints | Notes |
|--------|------|----------|---------|-------------|-------|
| `id` | `UUID` | NO | `gen_random_uuid()` | PK | |
| `name` | `TEXT` | NO | | | Display name |
| `slug` | `TEXT` | NO | | UNIQUE | URL-safe identifier |
| `logo_url` | `TEXT` | YES | | | |
| `settings` | `JSONB` | NO | `'{}'` | | Org-level config |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | | |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | | Auto-set by trigger |

**Trigger:** `trg_organizations_set_updated_at` -- auto-sets `updated_at` on update.

**Source:** `db/migrations/0001_mvp_baseline.up.sql`

---

### `locations`

Physical or logical locations within an organization. Used for inbox routing and location-scoped invoice access.

| Column | Type | Nullable | Default | Constraints | Notes |
|--------|------|----------|---------|-------------|-------|
| `id` | `UUID` | NO | `gen_random_uuid()` | PK | |
| `org_id` | `UUID` | NO | | FK -> organizations(id) CASCADE | |
| `name` | `TEXT` | NO | | | |
| `address` | `TEXT` | YES | | | |
| `is_active` | `BOOLEAN` | NO | `TRUE` | | Soft delete |
| `intake_email` | `TEXT` | YES | | | Email address for invoice intake |
| `intake_enabled` | `BOOLEAN` | NO | `TRUE` | | Whether email intake is active |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | | |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | | Auto-set by trigger |

**Trigger:** `trg_locations_set_updated_at`

**Indexes:**
- `idx_locations_org_id` on `(org_id)`

**Source:** `db/migrations/0001_mvp_baseline.up.sql`, `0009_location_inbox_and_guardrails.up.sql`

---

### `users`

Application users, linked to Clerk for authentication. Supports multiple Clerk environment IDs (dev/prod) for the same user.

| Column | Type | Nullable | Default | Constraints | Notes |
|--------|------|----------|---------|-------------|-------|
| `id` | `UUID` | NO | `gen_random_uuid()` | PK | |
| `org_id` | `UUID` | NO | | FK -> organizations(id) CASCADE | |
| `location_id` | `UUID` | YES | | FK -> locations(id) SET NULL | Staff see only this location |
| `external_id` | `TEXT` | NO | | UNIQUE | Primary Clerk user ID |
| `clerk_dev_id` | `TEXT` | YES | | UNIQUE (partial, WHERE NOT NULL) | Clerk dev-env ID |
| `clerk_prod_id` | `TEXT` | YES | | UNIQUE (partial, WHERE NOT NULL) | Clerk prod-env ID |
| `email` | `TEXT` | NO | | | |
| `display_name` | `TEXT` | YES | | | |
| `role` | `TEXT` | NO | `'staff'` | CHECK: `admin`, `manager`, `staff` | Controls RLS policy behavior |
| `is_active` | `BOOLEAN` | NO | `TRUE` | | Soft delete |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | | |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | | Auto-set by trigger |

**Trigger:** `trg_users_set_updated_at`

**Indexes:**
- `idx_users_org_id` on `(org_id)`
- `idx_users_external_id` on `(external_id)`
- `idx_users_clerk_dev_id_unique` on `(clerk_dev_id)` WHERE NOT NULL (partial unique)
- `idx_users_clerk_prod_id_unique` on `(clerk_prod_id)` WHERE NOT NULL (partial unique)

**Source:** `db/migrations/0001_mvp_baseline.up.sql`, `0010_clerk_multi_env_identity.up.sql`

---

### `invoices`

The central entity. Represents a single invoice document being processed through the system.

| Column | Type | Nullable | Default | Constraints | Notes |
|--------|------|----------|---------|-------------|-------|
| `id` | `UUID` | NO | `gen_random_uuid()` | PK | |
| `org_id` | `UUID` | NO | | FK -> organizations(id) CASCADE | Tenant isolation |
| `location_id` | `UUID` | YES | | FK -> locations(id) SET NULL | Location scoping |
| `status` | `TEXT` | NO | `'uploaded'` | CHECK: see [Status State Machine](#invoice-status-state-machine) | Current lifecycle state |
| `processing_stage` | `TEXT` | YES | | CHECK: `rotate_pdf`, `ocr`, `extraction`, `verification`, `duplicate_check`, `validation`, `repair_pricing`, `classification` | Current pipeline step |
| `source` | `TEXT` | NO | `'web_upload'` | CHECK: `web_upload`, `email` | How the invoice arrived |
| `vendor_name` | `TEXT` | YES | | | Extracted by LLM |
| `invoice_number` | `TEXT` | YES | | | Extracted by LLM |
| `invoice_date` | `DATE` | YES | | | Extracted by LLM |
| `total_amount` | `NUMERIC(12,2)` | YES | | | Extracted by LLM |
| `original_filename` | `TEXT` | NO | | | Original PDF filename |
| `stored_path` | `TEXT` | NO | | | GCS path |
| `file_hash` | `TEXT` | YES | | | SHA-256 hash for email dedup |
| `metadata` | `JSONB` | NO | `'{}'` | | Flexible extraction metadata |
| `raw_text` | `TEXT` | YES | | | OCR output text |
| `confidence_scores` | `JSONB` | YES | | | Per-stage confidence values |
| `error_message` | `TEXT` | YES | | | Last error description |
| `progress` | `SMALLINT` | NO | `0` | | 0-100 processing progress (Realtime) |
| `duplicate_status` | `TEXT` | NO | `'unchecked'` | CHECK: `unchecked`, `none`, `suspected`, `confirmed_duplicate`, `dismissed` | Duplicate detection result |
| `duplicate_of` | `UUID` | YES | | FK -> invoices(id) SET NULL | Points to the original invoice |
| `duplicate_group_id` | `UUID` | YES | | | Groups related duplicates |
| `has_total_mismatch` | `BOOLEAN` | NO | `FALSE` | | Line items don't sum to total |
| `is_non_invoice` | `BOOLEAN` | NO | `FALSE` | | Document is not an invoice |
| `uploaded_by` | `UUID` | YES | | FK -> users(id) SET NULL | Who uploaded |
| `approved_by` | `UUID` | YES | | FK -> users(id) SET NULL | Who approved |
| `uploaded_at` | `TIMESTAMPTZ` | NO | `NOW()` | | |
| `processed_at` | `TIMESTAMPTZ` | YES | | | Pipeline completion time |
| `approved_at` | `TIMESTAMPTZ` | YES | | | |
| `exported_at` | `TIMESTAMPTZ` | YES | | | |
| `rejection_note` | `TEXT` | YES | | | |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | | |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | | Auto-set by trigger |

**Trigger:** `trg_invoices_set_updated_at`

**Indexes:** See [Indexing Strategy](#indexing-strategy) for the complete list.

**Source:** `db/migrations/0001_mvp_baseline.up.sql`, `0002_add_workers_schema.up.sql`, `0006_add_duplicate_detection.up.sql`, `0009_location_inbox_and_guardrails.up.sql`, `0012_add_has_total_mismatch.up.sql`, `0014_add_non_invoice_flag.up.sql`

---

### `invoice_line_items`

Individual line items extracted from an invoice. Replaced atomically during processing via the `upsert_line_items()` RPC.

| Column | Type | Nullable | Default | Constraints | Notes |
|--------|------|----------|---------|-------------|-------|
| `id` | `UUID` | NO | `gen_random_uuid()` | PK | |
| `invoice_id` | `UUID` | NO | | FK -> invoices(id) CASCADE | |
| `sort_order` | `SMALLINT` | NO | | | Display order |
| `quantity` | `NUMERIC(10,3)` | YES | | | |
| `size` | `TEXT` | YES | | | Package size descriptor |
| `unit` | `TEXT` | YES | | | Unit of measure |
| `description` | `TEXT` | YES | | | Item description |
| `item_code` | `TEXT` | YES | | | Vendor item/SKU code |
| `unit_price` | `NUMERIC(12,4)` | YES | | | Per-unit price (4 decimal places) |
| `extended_price` | `NUMERIC(12,2)` | YES | | | qty * unit_price |
| `tax_amount` | `NUMERIC(12,2)` | YES | | | Per-line tax amount |
| `category` | `TEXT` | YES | | | GL category (set by classify step) |
| `account` | `INTEGER` | YES | | | GL account number |
| `sub_account` | `INTEGER` | YES | | | GL sub-account number |
| `extra` | `JSONB` | NO | `'{}'` | | Overflow fields |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | | |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | | Auto-set by trigger |

**Trigger:** `trg_invoice_line_items_set_updated_at`

**Indexes:**
- `idx_invoice_line_items_invoice_id` on `(invoice_id)`
- `idx_invoice_line_items_category` on `(category)`

**Source:** `db/migrations/0001_mvp_baseline.up.sql`, `0013_add_line_item_tax_amount.up.sql`

---

### `vendor_rules`

Per-vendor configuration within an organization. Stores GL account mappings and category overrides used during the classification pipeline step.

| Column | Type | Nullable | Default | Constraints | Notes |
|--------|------|----------|---------|-------------|-------|
| `id` | `UUID` | NO | `gen_random_uuid()` | PK | |
| `org_id` | `UUID` | NO | | FK -> organizations(id) CASCADE | |
| `vendor_name` | `TEXT` | NO | | | Case-insensitive unique with org_id |
| `is_active` | `BOOLEAN` | NO | `TRUE` | | Soft disable |
| `field_mappings` | `JSONB` | NO | `'{}'` | | Custom extraction field mappings |
| `category_overrides` | `JSONB` | NO | `'{}'` | | `{category: {account, sub_account}}` |
| `approved_emails` | `TEXT[]` | NO | `'{}'` | | Allowlisted sender emails |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | | |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | | Auto-set by trigger |

**Trigger:** `trg_vendor_rules_set_updated_at`

**Indexes:**
- `idx_vendor_rules_org_vendor_name_unique` on `(org_id, LOWER(vendor_name))` -- UNIQUE, case-insensitive

**Source:** `db/migrations/0001_mvp_baseline.up.sql`

---

### `processing_jobs`

Tracks each processing attempt for an invoice. Supports concurrent-safe locking via a partial unique index.

| Column | Type | Nullable | Default | Constraints | Notes |
|--------|------|----------|---------|-------------|-------|
| `id` | `UUID` | NO | `gen_random_uuid()` | PK | |
| `invoice_id` | `UUID` | NO | | FK -> invoices(id) CASCADE | |
| `attempt` | `SMALLINT` | NO | `1` | | Retry count |
| `status` | `TEXT` | NO | `'pending'` | CHECK: `pending`, `running`, `completed`, `failed` | |
| `stage` | `TEXT` | YES | | CHECK: `rotate_pdf`, `ocr`, `extraction`, `verification`, `duplicate_check`, `validation`, `repair_pricing`, `classification`, `export` | Last pipeline stage executed |
| `started_at` | `TIMESTAMPTZ` | YES | | | Lock acquisition time |
| `completed_at` | `TIMESTAMPTZ` | YES | | | |
| `error_message` | `TEXT` | YES | | | |
| `metadata` | `JSONB` | NO | `'{}'` | | |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | | |

**Indexes:**
- `idx_processing_jobs_invoice_id` on `(invoice_id)`
- `idx_processing_jobs_active_lock` on `(invoice_id)` WHERE `status = 'running'` -- UNIQUE, ensures one running job per invoice
- `idx_processing_jobs_created_at_id_desc` on `(created_at DESC, id DESC)`
- `idx_processing_jobs_status_created_at_id_desc` on `(status, created_at DESC, id DESC)`
- `idx_processing_jobs_invoice_created_at_id_desc` on `(invoice_id, created_at DESC, id DESC)`

**Source:** `db/migrations/0001_mvp_baseline.up.sql`, `0002_add_workers_schema.up.sql`, `0007_dashboard_history_query_indexes.up.sql`

---

### `email_ingestions`

Tracks inbound email messages processed by the email intake worker. Deduplication is enforced by a composite unique index on `(org_id, location_id, message_id)`.

| Column | Type | Nullable | Default | Constraints | Notes |
|--------|------|----------|---------|-------------|-------|
| `id` | `UUID` | NO | `gen_random_uuid()` | PK | |
| `org_id` | `UUID` | NO | | FK -> organizations(id) CASCADE | |
| `location_id` | `UUID` | YES | | FK -> locations(id) SET NULL | Which location inbox received this |
| `message_id` | `TEXT` | NO | | Part of composite unique | RFC 822 Message-ID |
| `from_email` | `TEXT` | NO | | | Sender address |
| `subject` | `TEXT` | NO | | | Email subject line |
| `status` | `TEXT` | NO | `'received'` | CHECK: `received`, `processing`, `completed`, `failed` | |
| `attachment_count` | `INTEGER` | NO | `0` | | |
| `error_message` | `TEXT` | YES | | | |
| `received_at` | `TIMESTAMPTZ` | YES | | | Original email receive time |
| `processed_at` | `TIMESTAMPTZ` | YES | | | |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | | |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | | Auto-set by trigger |

**Trigger:** `trg_email_ingestions_set_updated_at`

**Indexes:**
- `idx_email_ingestions_org_id` on `(org_id)`
- `idx_email_ingestions_status` on `(status)`
- `idx_email_ingestions_location_id` on `(location_id)`
- `idx_email_ingestions_org_location_message_id_unique` on `(org_id, COALESCE(location_id, '00000000-...'), message_id)` -- UNIQUE

**Source:** `db/migrations/0002_add_workers_schema.up.sql`, `0009_location_inbox_and_guardrails.up.sql`

---

### `email_attachments`

Individual PDF attachments extracted from email messages. Each links to its parent `email_ingestions` row and optionally to the `invoices` row created from it.

| Column | Type | Nullable | Default | Constraints | Notes |
|--------|------|----------|---------|-------------|-------|
| `id` | `UUID` | NO | `gen_random_uuid()` | PK | |
| `email_ingestion_id` | `UUID` | NO | | FK -> email_ingestions(id) CASCADE | |
| `invoice_id` | `UUID` | YES | | FK -> invoices(id) SET NULL | Created invoice (if any) |
| `filename` | `TEXT` | NO | | | Original attachment filename |
| `status` | `TEXT` | NO | `'pending'` | CHECK: `pending`, `queued`, `skipped`, `failed` | |
| `stored_path` | `TEXT` | YES | | | GCS path |
| `error_message` | `TEXT` | YES | | | |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | | |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | | Auto-set by trigger |

**Trigger:** `trg_email_attachments_set_updated_at`

**Indexes:**
- `idx_email_attachments_ingestion_id` on `(email_ingestion_id)`
- `idx_email_attachments_invoice_id` on `(invoice_id)`

**Source:** `db/migrations/0002_add_workers_schema.up.sql`

---

### `audit_logs`

Immutable append-only log of significant actions within the system.

| Column | Type | Nullable | Default | Constraints | Notes |
|--------|------|----------|---------|-------------|-------|
| `id` | `UUID` | NO | `gen_random_uuid()` | PK | |
| `org_id` | `UUID` | NO | | FK -> organizations(id) CASCADE | |
| `user_id` | `UUID` | YES | | FK -> users(id) SET NULL | NULL for system actions |
| `action` | `TEXT` | NO | | | e.g., `invoice.approved`, `invoice.exported` |
| `resource_type` | `TEXT` | NO | | | e.g., `invoice`, `vendor_rule` |
| `resource_id` | `UUID` | YES | | | ID of the affected resource |
| `changes` | `JSONB` | YES | | | Before/after values |
| `ip_address` | `INET` | YES | | | Client IP |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | | Immutable -- no `updated_at` |

**Indexes:**
- `idx_audit_logs_org_created_at_desc` on `(org_id, created_at DESC)` -- for timeline queries
- `idx_audit_logs_resource` on `(resource_type, resource_id)` -- for "what happened to X?" queries

**Source:** `db/migrations/0001_mvp_baseline.up.sql`

---

## Multi-Tenancy Model

Invoice Intelligence uses a shared-schema, shared-database multi-tenancy model enforced entirely at the PostgreSQL layer through Row-Level Security.

### Hierarchy

```
Organization (top-level tenant boundary)
  |
  +-- Location(s)                   (physical sites or logical groupings)
  |     |
  |     +-- Invoices                (scoped to org + location)
  |     +-- Email Ingestions        (scoped to org + location)
  |
  +-- User(s)                       (belong to org, optionally assigned to location)
  |     role: admin | manager | staff
  |
  +-- Vendor Rules                  (org-wide, admin-managed)
  +-- Audit Logs                    (org-wide, append-only)
```

### Access Rules by Role

| Role | Organizations | Locations | Invoices | Vendor Rules | Audit Logs |
|------|--------------|-----------|----------|-------------|------------|
| **admin** | Read own org, update own org | Read all in org | Read/write all in org | Full CRUD | Read all in org |
| **manager** | Read own org | Read all in org | Read/write own location | Read only | Read all in org |
| **staff** | Read own org | Read all in org | Read/write own location | Read only | Read all in org |

### How Tenant Resolution Works

1. **Clerk issues a JWT** containing `sub` (Clerk user ID) and `org_id` claims.
2. **Supabase PostgREST** sets `request.jwt.claims` as a PostgreSQL session variable.
3. **`current_user_org_id()`** extracts `org_id` from the JWT claims.
4. **`current_user_external_id()`** extracts `sub` from the JWT claims.
5. **`current_user_role()`** looks up the user's role by matching `external_id`, `clerk_dev_id`, or `clerk_prod_id` against the `sub` claim.
6. **`current_user_location_id()`** returns the user's assigned location.
7. **`can_access_location(p_location_id)`** returns TRUE if the user is an admin (sees all) or if `p_location_id` matches the user's assigned location.

```sql
-- Core resolution function (defined in 0003, refined in 0009/0010)
CREATE OR REPLACE FUNCTION public.current_user_org_id()
RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT COALESCE(
    (current_setting('request.jwt.claims', true)::jsonb ->> 'org_id')::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid
  );
$$;

-- Role resolution with multi-env Clerk support (defined in 0010)
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT LANGUAGE sql STABLE AS $$
  SELECT COALESCE(
    (SELECT u.role FROM public.users u
     WHERE (u.external_id = public.current_user_external_id()
            OR u.clerk_dev_id = public.current_user_external_id()
            OR u.clerk_prod_id = public.current_user_external_id())
       AND u.is_active = TRUE
     LIMIT 1),
    'staff'
  );
$$;
```

---

## Row-Level Security (RLS)

RLS is enabled on **all 10 tables**. Policies evolved across three migration generations:

1. **0001:** Org-only scoping (all users see all data in their org).
2. **0003:** Refined frontend policies with named descriptive policies.
3. **0009:** Location-aware and role-aware policies (admins see all, staff see only their location).

The current (post-0009) policy set is authoritative.

### Policy Summary by Table

#### `organizations`

| Policy | Operation | Rule |
|--------|-----------|------|
| `organizations_select_org_scope` | SELECT | `id = current_user_org_id()` |
| `organizations_update_admin_only` | UPDATE | `id = current_user_org_id() AND role = 'admin'` |

#### `users`

| Policy | Operation | Rule |
|--------|-----------|------|
| `Users can view members of their org` | SELECT | `org_id = current_user_org_id()` |

#### `locations`

| Policy | Operation | Rule |
|--------|-----------|------|
| `Users can view locations in their org` | SELECT | `org_id = current_user_org_id()` |

#### `invoices`

| Policy | Operation | Rule |
|--------|-----------|------|
| `invoices_select_scoped` | SELECT | `org_id = current_user_org_id() AND (admin OR can_access_location)` |
| `invoices_insert_scoped` | INSERT | `org_id = current_user_org_id() AND (admin OR can_access_location)` |
| `invoices_update_scoped` | UPDATE | `org_id = current_user_org_id() AND (admin OR can_access_location)` |

#### `invoice_line_items`

Scoped indirectly via join to `invoices`.

| Policy | Operation | Rule |
|--------|-----------|------|
| `invoice_line_items_select_scoped` | SELECT | EXISTS invoice in org AND (admin OR can_access_location) |
| `invoice_line_items_insert_scoped` | INSERT | EXISTS invoice in org AND (admin OR can_access_location) |
| `invoice_line_items_update_scoped` | UPDATE | EXISTS invoice in org AND (admin OR can_access_location) |
| `Users can delete line items...` | DELETE | EXISTS invoice in org (0011 -- org-only, predates location scoping) |

#### `processing_jobs`

Scoped via join to `invoices`.

| Policy | Operation | Rule |
|--------|-----------|------|
| `processing_jobs_select_scoped` | SELECT | EXISTS invoice in org AND (admin OR can_access_location) |
| `processing_jobs_insert_scoped` | INSERT | EXISTS invoice in org AND (admin OR can_access_location) |
| `processing_jobs_update_scoped` | UPDATE | EXISTS invoice in org AND (admin OR can_access_location) |
| `processing_jobs_delete_scoped` | DELETE | EXISTS invoice in org AND (admin OR can_access_location) |

#### `vendor_rules`

Admin-only for writes. All authenticated org users can read.

| Policy | Operation | Rule |
|--------|-----------|------|
| `vendor_rules_select_scoped` | SELECT | `org_id = current_user_org_id()` |
| `vendor_rules_insert_admin_only` | INSERT | `org_id = current_user_org_id() AND role = 'admin'` |
| `vendor_rules_update_admin_only` | UPDATE | `org_id = current_user_org_id() AND role = 'admin'` |
| `vendor_rules_delete_admin_only` | DELETE | `org_id = current_user_org_id() AND role = 'admin'` |

#### `email_ingestions`

| Policy | Operation | Rule |
|--------|-----------|------|
| `email_ingestions_select_scoped` | SELECT | `org_id = current_user_org_id() AND (admin OR can_access_location)` |
| `email_ingestions_insert_scoped` | INSERT | `org_id = current_user_org_id() AND (admin OR can_access_location)` |
| `email_ingestions_update_scoped` | UPDATE | `org_id = current_user_org_id() AND (admin OR can_access_location)` |
| `email_ingestions_delete_scoped` | DELETE | `org_id = current_user_org_id() AND (admin OR can_access_location)` |

#### `email_attachments`

Scoped via join to `email_ingestions`.

| Policy | Operation | Rule |
|--------|-----------|------|
| `email_attachments_select_scoped` | SELECT | EXISTS ingestion in org AND (admin OR can_access_location) |
| `email_attachments_insert_scoped` | INSERT | EXISTS ingestion in org AND (admin OR can_access_location) |
| `email_attachments_update_scoped` | UPDATE | EXISTS ingestion in org AND (admin OR can_access_location) |
| `email_attachments_delete_scoped` | DELETE | EXISTS ingestion in org AND (admin OR can_access_location) |

#### `audit_logs`

| Policy | Operation | Rule |
|--------|-----------|------|
| `Users can view audit logs in their org` | SELECT | `org_id = current_user_org_id()` |
| `Users can insert audit logs in their org` | INSERT | `org_id = current_user_org_id()` |

### RLS Bypass: Workers

Processing workers connect with the `service_role` key, which bypasses all RLS policies. This is intentional: workers need cross-tenant read access to process any invoice by ID, and they receive explicit invoice IDs from Pub/Sub messages. Workers are not exposed to user input for tenant selection.

---

## Invoice Status State Machine

### Status Values

| Status | Description | Set By |
|--------|-------------|--------|
| `uploaded` | PDF uploaded to GCS, row created | Frontend / Email Intake |
| `queued` | Pub/Sub message published | Frontend / Email Intake |
| `processing` | Worker acquired lock, pipeline running | Processing Worker |
| `ready_for_review` | Pipeline complete, awaiting human review | Processing Worker |
| `approved` | Human reviewed and approved | Frontend (user action) |
| `exported` | XLSX exported for GL import | Frontend (export action) |
| `failed` | Processing pipeline failed | Processing Worker |
| `cancelled` | Manually cancelled | Frontend (user action) |

### State Transitions

```
                                  ┌──── retry ─────┐
                                  │                 │
 uploaded ──▶ queued ──▶ processing ──▶ ready_for_review ──▶ approved ──▶ exported
                             │                                    │
                             └──▶ failed ◀────────────────────────┘
                                    │                (reject)
                                    │
                             cancelled ◀──── (manual cancel from any non-terminal state)
```

| From | To | Trigger |
|------|----|---------|
| `uploaded` | `queued` | Frontend publishes Pub/Sub message after GCS upload |
| `queued` | `processing` | Worker acquires processing lock |
| `processing` | `ready_for_review` | Pipeline completes successfully |
| `processing` | `failed` | Pipeline encounters permanent error |
| `ready_for_review` | `approved` | User clicks approve in review UI |
| `approved` | `exported` | User exports to XLSX |
| `ready_for_review` | `failed` | User rejects (triggers re-processing) |
| `failed` | `queued` | Retry (re-publish to Pub/Sub) |
| Any | `cancelled` | Manual cancellation |

### Processing Stages (within `processing` status)

The `processing_stage` column tracks granular progress within the pipeline:

```
rotate_pdf -> ocr -> extraction -> verification -> duplicate_check -> validation -> repair_pricing -> classification
```

| Stage | Weight | Description |
|-------|--------|-------------|
| `rotate_pdf` | 5% | Fix PDF page orientation |
| `ocr` | 28% | Cloud Vision API text extraction |
| `extraction` | 20% | Gemini LLM structured data extraction |
| `verification` | 5% | Non-invoice document detection |
| `duplicate_check` | 5% | Vendor+invoice number duplicate matching |
| `validation` | 7% | Field and total amount validation |
| `repair_pricing` | 5% | Gemini conditional price repair |
| `classification` | 25% | Gemini GL category classification |

The `progress` column (0-100) provides realtime progress to the frontend via Supabase Realtime subscriptions.

### Duplicate Status Values

| Status | Description |
|--------|-------------|
| `unchecked` | Not yet checked (default) |
| `none` | Checked, no duplicates found |
| `suspected` | Matching vendor+invoice# found |
| `confirmed_duplicate` | User confirmed as duplicate |
| `dismissed` | User dismissed the duplicate alert |

---

## Repository Pattern

The worker application uses a repository pattern to abstract database access. All repositories live in `/workers/src/repositories/` and share a common base connection manager.

### Architecture

```
┌──────────────────────────────────────────────────────────┐
│  SupabaseClientManager (base.py)                          │
│  - Holds a single supabase.Client with service_role key   │
│  - Shared across all repositories in a worker instance    │
└───────────────────┬──────────────────────────────────────┘
                    │ injected via constructor
     ┌──────────────┼──────────────┬───────────────┬──────────────────┐
     ▼              ▼              ▼               ▼                  ▼
InvoiceRepo   LineItemRepo   ProcJobRepo   VendorRuleRepo   EmailIngestionRepo
```

### Base: `SupabaseClientManager`

**File:** `/workers/src/repositories/base.py`

```python
class SupabaseClientManager:
    """Manages a shared Supabase client using service_role key."""

    def __init__(self, url: str, service_role_key: str, timeout: float = 30.0) -> None:
        options = ClientOptions(postgrest_client_timeout=int(timeout))
        self._client: Client = create_client(url, service_role_key, options)

    @property
    def client(self) -> Client:
        return self._client
```

### Repository Classes

| Repository | File | Table(s) | Key Methods |
|------------|------|----------|-------------|
| `InvoiceRepository` | `invoice_repo.py` | `invoices` | `get_by_id()`, `insert()`, `update_status()`, `update_processing_stage()`, `store_raw_text()`, `store_extraction_results()`, `update_metadata()`, `update_progress()`, `find_duplicates()`, `update_duplicate_status()`, `advisory_lock()` / `advisory_unlock()`, `find_recent_by_file_hash()`, `update_has_total_mismatch()`, `update_non_invoice_flag()` |
| `LineItemRepository` | `line_item_repo.py` | `invoice_line_items` | `bulk_upsert()` (via RPC), `get_by_invoice_id()`, `has_classified_items()` |
| `ProcessingJobRepository` | `processing_job_repo.py` | `processing_jobs` | `acquire_lock()` (via RPC), `update_stage()`, `complete()`, `fail()`, `release_stale_locks()` |
| `VendorRuleRepository` | `vendor_rule_repo.py` | `vendor_rules` | `get_category_overrides()`, `get_account_mapping()` |
| `EmailIngestionRepository` | `email_ingestion_repo.py` | `email_ingestions`, `email_attachments` | `message_id_exists()`, `create_ingestion()`, `update_status()`, `create_attachment()`, `update_attachment_status()` |

### Conventions

- **No raw SQL.** Repositories use the Supabase PostgREST query builder exclusively. Complex operations use PostgreSQL RPCs.
- **Domain model mapping.** Each repository has a `_to_record()` or `_to_model()` static method that maps PostgREST response dicts to domain dataclasses (defined in `/workers/src/domain/models.py`).
- **Service role access.** Workers bypass RLS via the `service_role` key. Tenant isolation in worker context is guaranteed by the Pub/Sub message containing a specific `invoice_id`.
- **Logging.** All state-changing operations log at INFO level with `invoice_id` for traceability.

### RPC Functions Used by Repositories

| RPC | Called by | Purpose |
|-----|-----------|---------|
| `upsert_line_items(p_invoice_id, p_items)` | `LineItemRepository.bulk_upsert()` | Atomic delete-all + insert-all for line items in a single transaction |
| `acquire_processing_lock(p_invoice_id, p_attempt)` | `ProcessingJobRepository.acquire_lock()` | Race-condition-safe job creation; returns UUID or NULL |
| `advisory_lock_invoice_dedup(lock_key)` | `InvoiceRepository.advisory_lock()` | Session-level advisory lock for duplicate detection serialization |
| `advisory_unlock_invoice_dedup(lock_key)` | `InvoiceRepository.advisory_unlock()` | Release advisory lock |
| `get_dashboard_stats_aggregate()` | Frontend (via Supabase JS) | Single-roundtrip dashboard counter aggregation |

---

## Migration Strategy

### File Structure

All migrations live in `/db/migrations/` and follow a strict naming convention:

```
NNNN_<description>.up.sql     -- forward migration
NNNN_<description>.down.sql   -- rollback migration
```

Where `NNNN` is a zero-padded sequential number (0001, 0002, ..., 0015).

### Current Migration Index

| # | Name | Description |
|---|------|-------------|
| 0001 | `mvp_baseline` | Core schema: all 8 original tables, triggers, indexes, initial RLS policies, `current_user_org_id()` helper |
| 0002 | `add_workers_schema` | `invoices.progress`, `email_ingestions`/`email_attachments` tables, `upsert_line_items()` RPC, `acquire_processing_lock()` RPC |
| 0003 | `rls_policies` | Refined frontend RLS policies with descriptive names, `current_user_external_id()` helper |
| 0004 | `rebrand_to_oaisis` | Seed data rebrand (org/user display names) |
| 0005 | `fix_processing_stage_constraint` | Add `rotate_pdf` to processing stage CHECK constraints |
| 0006 | `add_duplicate_detection` | `duplicate_status`, `duplicate_of`, `duplicate_group_id` columns; dedup indexes; advisory lock functions; `duplicate_check` stage |
| 0007 | `dashboard_history_query_indexes` | Performance indexes for dashboard stats, recent invoices, and processing history pagination |
| 0008 | `dashboard_stats_rpc` | `get_dashboard_stats_aggregate()` RPC function |
| 0009 | `location_inbox_and_guardrails` | Location inbox (`intake_email`, `intake_enabled`), `file_hash` column, role/location-aware RLS policies, helper functions |
| 0010 | `clerk_multi_env_identity` | `clerk_dev_id`/`clerk_prod_id` columns, updated identity resolution functions |
| 0011 | `add_line_items_delete_policy` | Missing DELETE RLS policy for `invoice_line_items` |
| 0012 | `add_has_total_mismatch` | `has_total_mismatch` boolean flag on invoices |
| 0013 | `add_line_item_tax_amount` | `tax_amount` column on line items, updated `upsert_line_items()` RPC |
| 0014 | `add_non_invoice_flag` | `is_non_invoice` flag, `verification` processing stage |
| 0015 | `add_repair_pricing_stage` | `repair_pricing` processing stage added to CHECK constraints |

### Application Rules

1. **Sequential execution.** Apply `.up.sql` files in numeric order.
2. **Transactional safety.** Each migration is wrapped in `BEGIN; ... COMMIT;`.
3. **Rollback in reverse.** Apply `.down.sql` files in reverse numeric order.
4. **Idempotent where possible.** Most DDL uses `IF NOT EXISTS` / `IF EXISTS` guards.
5. **No migration runner.** Migrations are applied manually via `psql` or the Supabase SQL Editor. There is no automated migration tool (e.g., no Flyway, no Alembic).

### Applying Migrations

```bash
# Forward: apply all in order
psql "$DATABASE_URL" -f db/migrations/0001_mvp_baseline.up.sql
psql "$DATABASE_URL" -f db/migrations/0002_add_workers_schema.up.sql
# ... continue in order through 0015

# Rollback: reverse order
psql "$DATABASE_URL" -f db/migrations/0015_add_repair_pricing_stage.down.sql
psql "$DATABASE_URL" -f db/migrations/0014_add_non_invoice_flag.down.sql
# ... continue in reverse
```

### Writing New Migrations

1. Determine the next sequence number (currently next is `0016`).
2. Create both `NNNN_<description>.up.sql` and `NNNN_<description>.down.sql`.
3. Wrap in `BEGIN; ... COMMIT;`.
4. Use `IF NOT EXISTS` / `IF EXISTS` guards on DDL.
5. If modifying CHECK constraints, use `DROP CONSTRAINT IF EXISTS` then `ADD CONSTRAINT`.
6. If modifying RLS policies, `DROP POLICY IF EXISTS` then `CREATE POLICY`.
7. Update the Migration Index table in `/db/README.md`.
8. Test both the up and down paths before merging.

---

## Audit Logging

### Schema

The `audit_logs` table is an append-only record of significant user and system actions. It has no `updated_at` column by design -- audit records are immutable once written.

### What Gets Logged

| Action | Resource Type | Triggered By |
|--------|--------------|-------------|
| `invoice.uploaded` | `invoice` | Frontend upload API |
| `invoice.approved` | `invoice` | User review action |
| `invoice.exported` | `invoice` | User export action |
| `invoice.cancelled` | `invoice` | User cancellation |
| `invoice.status_changed` | `invoice` | Status transitions |
| `vendor_rule.created` | `vendor_rule` | Admin creates rule |
| `vendor_rule.updated` | `vendor_rule` | Admin updates rule |
| `vendor_rule.deleted` | `vendor_rule` | Admin deletes rule |
| `user.created` | `user` | Clerk webhook sync |
| `user.role_changed` | `user` | Admin role change |

### Example Row

```json
{
  "id": "d7e8f9a0-1234-5678-9abc-def012345678",
  "org_id": "a0000000-0000-4000-8000-000000000001",
  "user_id": "c0000000-0000-4000-8000-000000000001",
  "action": "invoice.approved",
  "resource_type": "invoice",
  "resource_id": "b1234567-89ab-cdef-0123-456789abcdef",
  "changes": {
    "status": {"old": "ready_for_review", "new": "approved"}
  },
  "ip_address": "203.0.113.42",
  "created_at": "2026-03-09T14:30:00Z"
}
```

### Access Control

- RLS restricts audit log reads to the user's own organization.
- Insert is allowed for authenticated org members (policies trust the application layer to write correct records).
- There is no UPDATE or DELETE policy -- audit logs cannot be modified or removed through the PostgREST API.

### Retention

No automated retention policy is currently configured. All audit log rows are retained indefinitely. Future consideration: implement a pg_cron job or application-level archival for records older than a defined retention period.

---

## Indexing Strategy

The indexing approach prioritizes the most frequent query paths: dashboard aggregation, invoice listing/filtering, processing pipeline lookups, and duplicate detection.

### Complete Index Inventory

#### `organizations`
*(No additional indexes beyond PK and UNIQUE on slug)*

#### `locations`

| Index | Columns | Type | Purpose |
|-------|---------|------|---------|
| `idx_locations_org_id` | `(org_id)` | B-tree | Filter locations by org |

#### `users`

| Index | Columns | Type | Purpose |
|-------|---------|------|---------|
| `idx_users_org_id` | `(org_id)` | B-tree | Filter users by org |
| `idx_users_external_id` | `(external_id)` | B-tree | Clerk identity lookup |
| `idx_users_clerk_dev_id_unique` | `(clerk_dev_id)` WHERE NOT NULL | Unique partial | Dev env identity resolution |
| `idx_users_clerk_prod_id_unique` | `(clerk_prod_id)` WHERE NOT NULL | Unique partial | Prod env identity resolution |

#### `invoices`

| Index | Columns | Type | Purpose |
|-------|---------|------|---------|
| `idx_invoices_org_id` | `(org_id)` | B-tree | Base org filter |
| `idx_invoices_org_status` | `(org_id, status)` | B-tree | Dashboard status counts |
| `idx_invoices_org_vendor_name` | `(org_id, vendor_name)` | B-tree | Vendor filter |
| `idx_invoices_org_invoice_date_desc` | `(org_id, invoice_date DESC)` | B-tree | Date-sorted listing |
| `idx_invoices_org_invoice_number` | `(org_id, invoice_number)` | B-tree | Invoice number search |
| `idx_invoices_org_uploaded_at_id_desc` | `(org_id, uploaded_at DESC, id DESC)` | B-tree | Dashboard recent invoices, deterministic pagination |
| `idx_invoices_org_vendor_number` | `(org_id, LOWER(vendor_name), LOWER(invoice_number))` WHERE NOT NULL, NOT cancelled | Partial B-tree | Duplicate detection (case-insensitive) |
| `idx_invoices_duplicate_group` | `(duplicate_group_id)` WHERE NOT NULL | Partial B-tree | Fetch duplicate groups |
| `idx_invoices_duplicate_status` | `(org_id, duplicate_status)` WHERE `= 'suspected'` | Partial B-tree | Dashboard duplicate counter |
| `idx_invoices_org_duplicate_status` | `(org_id, duplicate_status)` | B-tree | Broader duplicate status queries |
| `idx_invoices_org_location_file_hash_uploaded_at` | `(org_id, location_id, file_hash, uploaded_at DESC)` WHERE `file_hash IS NOT NULL` | Partial B-tree | Email intake file-hash dedup |

#### `invoice_line_items`

| Index | Columns | Type | Purpose |
|-------|---------|------|---------|
| `idx_invoice_line_items_invoice_id` | `(invoice_id)` | B-tree | Join to invoices / RLS subquery |
| `idx_invoice_line_items_category` | `(category)` | B-tree | Category-based reporting |

#### `vendor_rules`

| Index | Columns | Type | Purpose |
|-------|---------|------|---------|
| `idx_vendor_rules_org_vendor_name_unique` | `(org_id, LOWER(vendor_name))` | Unique B-tree | Case-insensitive vendor uniqueness |

#### `processing_jobs`

| Index | Columns | Type | Purpose |
|-------|---------|------|---------|
| `idx_processing_jobs_invoice_id` | `(invoice_id)` | B-tree | Join to invoices / RLS subquery |
| `idx_processing_jobs_active_lock` | `(invoice_id)` WHERE `status = 'running'` | Unique partial | Guarantees one running job per invoice |
| `idx_processing_jobs_created_at_id_desc` | `(created_at DESC, id DESC)` | B-tree | Processing history pagination |
| `idx_processing_jobs_status_created_at_id_desc` | `(status, created_at DESC, id DESC)` | B-tree | Status-filtered history |
| `idx_processing_jobs_invoice_created_at_id_desc` | `(invoice_id, created_at DESC, id DESC)` | B-tree | Per-invoice job history |

#### `email_ingestions`

| Index | Columns | Type | Purpose |
|-------|---------|------|---------|
| `idx_email_ingestions_org_id` | `(org_id)` | B-tree | Org filter |
| `idx_email_ingestions_status` | `(status)` | B-tree | Status filter |
| `idx_email_ingestions_location_id` | `(location_id)` | B-tree | Location filter |
| `idx_email_ingestions_org_location_message_id_unique` | `(org_id, COALESCE(location_id, nil_uuid), message_id)` | Unique B-tree | Location-aware dedup |

#### `email_attachments`

| Index | Columns | Type | Purpose |
|-------|---------|------|---------|
| `idx_email_attachments_ingestion_id` | `(email_ingestion_id)` | B-tree | Join to parent ingestion |
| `idx_email_attachments_invoice_id` | `(invoice_id)` | B-tree | Link to created invoice |

#### `audit_logs`

| Index | Columns | Type | Purpose |
|-------|---------|------|---------|
| `idx_audit_logs_org_created_at_desc` | `(org_id, created_at DESC)` | B-tree | Org timeline queries |
| `idx_audit_logs_resource` | `(resource_type, resource_id)` | B-tree | "What happened to resource X?" |

### Index Design Principles

1. **Org-prefixed composite indexes.** Every query path starts with `org_id` scoping (enforced by RLS), so the leading column of most indexes is `org_id`.
2. **Partial indexes for hot paths.** Duplicate detection and active lock indexes use WHERE clauses to keep index size small and writes fast.
3. **Deterministic pagination.** Dashboard and history queries use `(timestamp DESC, id DESC)` compound sorts to guarantee stable cursor-based pagination.
4. **Case-insensitive matching.** `LOWER()` function indexes on vendor names and invoice numbers for case-insensitive duplicate detection and uniqueness.

---

## Key Design Decisions

### 1. Shared Schema with RLS (not Schema-Per-Tenant)

All tenants share the `public` schema. Isolation is enforced by PostgreSQL RLS policies, not separate schemas or databases. This was chosen for:
- Simpler migration management (one schema to migrate)
- Supabase platform compatibility (RLS is the standard Supabase multi-tenancy pattern)
- Lower operational overhead with a small number of tenants

**Tradeoff:** RLS adds per-query overhead. If the tenant count grows significantly, schema-per-tenant or database-per-tenant may need evaluation.

### 2. Service Role for Workers, Anon Key for Frontend

Workers bypass RLS with `service_role` because they process invoices from Pub/Sub messages containing explicit invoice IDs. They never receive user-supplied tenant context. This avoids the complexity of impersonating a user JWT in the worker context.

The frontend uses the `anon` key with Clerk JWT claims, letting RLS do all the heavy lifting for tenant isolation without any application-level `org_id` filtering.

### 3. UUID Primary Keys Everywhere

All tables use `gen_random_uuid()` (v4) for primary keys. This supports:
- Generating IDs in application code before database insertion (email intake generates IDs client-side)
- No sequential ID enumeration risk
- Compatibility with Supabase client libraries

### 4. Advisory Locks for Duplicate Detection

Duplicate detection uses PostgreSQL advisory locks (`pg_advisory_lock`) rather than table-level locks. This serializes concurrent duplicate checks for the same vendor+invoice# combination without blocking unrelated rows. The lock key is derived from a hash of `(org_id, vendor_name, invoice_number)`.

### 5. Partial Unique Index for Processing Lock

The `idx_processing_jobs_active_lock` unique partial index (`WHERE status = 'running'`) enforces that only one processing job can be running for a given invoice at any time. The `acquire_processing_lock()` RPC function catches the `unique_violation` exception and returns NULL, making concurrent lock acquisition safe without application-level locking.

### 6. Atomic Line Item Replacement via RPC

Line items are replaced atomically using the `upsert_line_items()` RPC, which deletes all existing items and inserts new ones in a single transaction. This avoids partial-update bugs and the complexity of diffing line items. The function runs as `SECURITY DEFINER` with a fixed `search_path` to avoid search-path injection.

### 7. Evolution of RLS Policies Through Migrations

RLS policies evolved across three phases (0001 -> 0003 -> 0009), with later migrations dropping earlier policies and creating replacements. This means the `.up.sql` files must be applied in order. The final authoritative policy set comes from migrations 0009 and 0011.

### 8. Multi-Environment Clerk Identity

Migration 0010 added `clerk_dev_id` and `clerk_prod_id` columns to support different Clerk user IDs across development and production environments, both mapping to the same database user. The identity resolution functions check all three ID columns (`external_id`, `clerk_dev_id`, `clerk_prod_id`) when resolving the current user.

### 9. JSONB for Flexible Metadata

Several tables use JSONB columns (`metadata`, `confidence_scores`, `extra`, `settings`, `field_mappings`, `category_overrides`) for semi-structured data that evolves faster than the schema. This avoids frequent schema migrations for new extraction fields or vendor-specific configuration.

### 10. Soft Validation (Warnings, Not Rejections)

The `has_total_mismatch` and `is_non_invoice` flags are boolean indicators rather than hard gates. Invoices with validation issues still reach `ready_for_review` status so humans can make the final decision. This reflects the design philosophy that AI extraction is assistive, not authoritative.
