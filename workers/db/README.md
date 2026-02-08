# Database Migrations

SQL migrations for the Supabase PostgreSQL database used by the processing workers.

## Applying Migrations

Run the `.up.sql` files **in order** against your Supabase project using the SQL Editor or `psql`:

```bash
# Via psql
psql "$DATABASE_URL" -f db/migrations/0001_mvp_baseline.up.sql
psql "$DATABASE_URL" -f db/migrations/0002_add_workers_schema.up.sql
```

Or paste each file's contents into the **Supabase Dashboard > SQL Editor** and execute.

## Rolling Back

Run the `.down.sql` files in **reverse order**:

```bash
psql "$DATABASE_URL" -f db/migrations/0002_add_workers_schema.down.sql
psql "$DATABASE_URL" -f db/migrations/0001_mvp_baseline.down.sql
```

## Migration Index

| # | Name | Description |
|---|------|-------------|
| 0001 | `mvp_baseline` | Core schema: organizations, locations, users, invoices, invoice_line_items, vendor_rules, processing_jobs, audit_logs. Includes RLS policies, `set_updated_at()` trigger, `current_user_org_id()` helper. |
| 0002 | `add_workers_schema` | Workers additions: `invoices.progress` column, `email_ingestions` + `email_attachments` tables, `upsert_line_items()` RPC, `acquire_processing_lock()` RPC. |

## Seeding Data

After applying migrations, seed vendor account mappings:

```bash
cd InvoiceProcessor/workers
python scripts/seed_account_mapping.py <csv_path> <org_id> <vendor_name>
```

## Convention

- Files are numbered `NNNN_<description>.{up,down}.sql`
- Each `.up.sql` has a matching `.down.sql` rollback
- Wrap migrations in `BEGIN; ... COMMIT;` for transactional safety
