# Database Migrations

This folder contains SQL-first migrations for the Invoice Intelligence Postgres schema.

## Files

- `0001_mvp_baseline.up.sql`: Creates MVP schema, constraints, indexes, timestamp triggers, and RLS-ready policies.
- `0001_mvp_baseline.down.sql`: Rolls back the baseline schema.

## Prerequisites

- Postgres 14+ (Supabase default is compatible).
- `psql` client installed for local/CLI execution.
- A valid `DATABASE_URL`.

Example:

```bash
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54322/postgres"
```

## Apply Migration

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/db/migrations/0001_mvp_baseline.up.sql
```

### Hosted Supabase (Option A: psql direct)

```bash
export DATABASE_URL="postgresql://postgres:<password>@db.<project-ref>.supabase.co:5432/postgres?sslmode=require"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/db/migrations/0001_mvp_baseline.up.sql
```

### Hosted Supabase (Option B: SQL Editor)

1. Open Supabase Dashboard -> SQL Editor.
2. Paste `backend/db/migrations/0001_mvp_baseline.up.sql`.
3. Run the script.

## Rollback Migration

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/db/migrations/0001_mvp_baseline.down.sql
```

## Smoke Verification Queries

Run these after apply:

```sql
SELECT tablename
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN (
    'organizations',
    'locations',
    'users',
    'invoices',
    'invoice_line_items',
    'vendor_rules',
    'processing_jobs',
    'audit_logs'
  )
ORDER BY tablename;
```

```sql
SELECT indexname
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
    'idx_invoices_org_status',
    'idx_invoices_org_invoice_date_desc',
    'idx_vendor_rules_org_vendor_name_unique',
    'idx_audit_logs_org_created_at_desc'
  )
ORDER BY indexname;
```

```sql
SELECT relname, relrowsecurity
FROM pg_class
WHERE relname IN (
  'locations',
  'users',
  'invoices',
  'invoice_line_items',
  'vendor_rules',
  'processing_jobs',
  'audit_logs'
)
ORDER BY relname;
```

## Notes

- Use `service_role` for backend write paths that require bypassing RLS.
- End-user reads/writes must flow through auth tokens and table policies.
- Policies are compatible with either Supabase Auth (`users.id = auth.uid()`) or Clerk-style third-party JWTs (`users.external_id = auth.jwt()->>'sub'`).
