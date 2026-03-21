# Database Migrations

Central SQL migrations for the Supabase PostgreSQL database, shared by both the Next.js frontend and processing workers.

## Applying Migrations

Run the `.up.sql` files **in order** against your Supabase project using the SQL Editor or `psql`:

```bash
# Via psql
psql "$DATABASE_URL" -f backend/db/migrations/0001_mvp_baseline.up.sql
psql "$DATABASE_URL" -f backend/db/migrations/0002_add_workers_schema.up.sql
# ... continue in order
```

Or paste each file's contents into the **Supabase Dashboard > SQL Editor** and execute.

## Rolling Back

Run the `.down.sql` files in **reverse order**:

```bash
psql "$DATABASE_URL" -f backend/db/migrations/0008_dashboard_stats_rpc.down.sql
psql "$DATABASE_URL" -f backend/db/migrations/0007_dashboard_history_query_indexes.down.sql
psql "$DATABASE_URL" -f backend/db/migrations/0006_add_duplicate_detection.down.sql
psql "$DATABASE_URL" -f backend/db/migrations/0004_rebrand_to_oaisis.down.sql
# ... continue in reverse
```

## Migration Index

| # | Name | Description |
|---|------|-------------|
| 0001 | `mvp_baseline` | Core schema: organizations, locations, users, invoices, invoice_line_items, vendor_rules, processing_jobs, audit_logs. Includes RLS policies, `set_updated_at()` trigger, `current_user_org_id()` helper. |
| 0002 | `add_workers_schema` | Workers additions: `invoices.progress` column, `email_ingestions` + `email_attachments` tables, `upsert_line_items()` RPC, `acquire_processing_lock()` RPC. |
| 0003 | `rls_policies` | Row-level security policies for frontend Supabase access. |
| 0004 | `rebrand_to_oaisis` | Rebrand org/app naming. |
| 0005 | `fix_processing_stage_constraint` | Fix `processing_stage` CHECK constraint to include `rotate_pdf`. |
| 0006 | `add_duplicate_detection` | Duplicate detection: `duplicate_status`, `duplicate_of`, `duplicate_group_id` columns, lookup indexes, advisory lock functions, `duplicate_check` processing stage. |
| 0007 | `dashboard_history_query_indexes` | Additive indexes for dashboard stats/recent invoices and deterministic processing-history pagination/filter paths. |
| 0008 | `dashboard_stats_rpc` | Adds `get_dashboard_stats_aggregate()` RPC to return dashboard counters in a single org-scoped query. |

## Query Assumptions (Dashboard + History)

- Dashboard and processing-history reads rely on Supabase RLS for org scoping; query helpers do not inject explicit `org_id` filters in application code.
- Dashboard stats use `get_dashboard_stats_aggregate()` RPC for single-roundtrip org-scoped aggregates.
- Recent invoices query uses deterministic ordering: `uploaded_at DESC, id DESC`.
- Processing history query uses deterministic ordering: `created_at DESC, id DESC`.
- Indexes in migration `0007` support these exact read paths.

## Seeding Data

After applying migrations, seed vendor account mappings:

```bash
cd InvoiceProcessor/backend/worker-invoice-processor
python scripts/seed_account_mapping.py <csv_path> <org_id> <vendor_name>
```

## Convention

- Files are numbered `NNNN_<description>.{up,down}.sql`
- Each `.up.sql` has a matching `.down.sql` rollback
- Wrap migrations in `BEGIN; ... COMMIT;` for transactional safety
