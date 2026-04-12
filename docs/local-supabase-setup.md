# Local Supabase Setup (Windows)

Run a local Supabase instance for isolated development and testing. No interference from staging/production services.

## Prerequisites

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) — must be running
- [Scoop](https://scoop.sh/) — Windows package manager (for installing the Supabase CLI)

## 1. Install Supabase CLI

Global install via npm is **not supported**. Use Scoop:

```powershell
# Install Scoop (skip if already installed)
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
irm get.scoop.sh | iex

# Add the Supabase bucket and install
scoop bucket add supabase https://github.com/supabase/scoop-bucket.git
scoop install supabase

# Verify
supabase --version
```

## 2. Initialize Supabase

From the monorepo root:

```powershell
cd d:\repos\invoice_intelligence\InvoiceProcessor
supabase init
```

This creates a `supabase/` directory with `config.toml`. The directory is gitignored.

## 3. Start Local Supabase

```powershell
supabase start
```

First run pulls Docker images — may take a few minutes. When done, it prints:

```
API URL:            http://127.0.0.1:54321
GraphQL URL:        http://127.0.0.1:54321/graphql/v1
S3 Storage URL:     http://127.0.0.1:54321/storage/v1/s3
DB URL:             postgresql://postgres:postgres@127.0.0.1:54322/postgres
Studio URL:         http://127.0.0.1:54323
Inbucket URL:       http://127.0.0.1:54324
anon key:           eyJ...
service_role key:   eyJ...
JWT secret:         super-secret-jwt-token-...
```

Save the `service_role key` — you'll need it for your `.env`.

### Useful Commands

```powershell
supabase start      # Start all services
supabase stop       # Stop all services (preserves data)
supabase stop --no-backup  # Stop and discard data
supabase status     # Show running services and credentials
supabase db reset   # Drop and recreate DB, reapply migrations
```

### Local Studio

Open [http://127.0.0.1:54323](http://127.0.0.1:54323) in your browser for the Supabase Studio UI — table editor, SQL editor, auth management, etc.

## 4. Apply Migrations

Apply all project migrations to the local database:

```powershell
cd d:\repos\invoice_intelligence\InvoiceProcessor

# Apply all .up.sql files in order
Get-ChildItem backend\db\migrations\*.up.sql | Sort-Object Name | ForEach-Object {
  Write-Host "Applying $($_.Name)..."
  psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -f $_.FullName
}
```

If you don't have `psql` installed, use the Supabase Studio SQL editor at [http://127.0.0.1:54323](http://127.0.0.1:54323) — paste each migration file's contents and run.

### Alternative: Link Migrations Directory

If you symlink or copy migrations into the Supabase directory, `supabase db reset` will apply them automatically:

```powershell
# Create symlink (run as Administrator)
New-Item -ItemType SymbolicLink -Path supabase\migrations -Target backend\db\migrations
```

Then `supabase db reset` drops the DB and reapplies all migrations in order.

## 5. Seed Test Data

After migrations are applied, insert test data via the SQL editor or `psql`:

```sql
-- Create a test organization
INSERT INTO organizations (id, name, slug)
VALUES ('00000000-0000-0000-0000-000000000001', 'Local Test Org', 'local-test');

-- Create a test user
INSERT INTO users (id, org_id, email, display_name, role, is_active, external_id)
VALUES (
  '00000000-0000-0000-0000-000000000010',
  '00000000-0000-0000-0000-000000000001',
  'dev@local.test',
  'Dev User',
  'admin',
  true,
  'clerk_local_dev'
);

-- Create stale invoices (for testing reminders)
INSERT INTO invoices (
  org_id, uploaded_by, status, vendor_name, total_amount,
  processed_at, uploaded_at, original_filename, stored_path
) VALUES
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000010',
   'ready_for_review', 'Acme Foods', 199.99,
   now() - interval '50 hours', now() - interval '51 hours',
   'acme-invoice.pdf', 'test/acme-invoice.pdf'),
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000010',
   'ready_for_review', 'Sysco North Texas', 1250.00,
   now() - interval '72 hours', now() - interval '73 hours',
   'sysco-invoice.pdf', 'test/sysco-invoice.pdf'),
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000010',
   'ready_for_review', 'Dairyland Produce', 430.50,
   now() - interval '100 hours', now() - interval '101 hours',
   'dairyland-invoice.pdf', 'test/dairyland-invoice.pdf');
```

## 6. Configure Apps to Use Local Supabase

Update each app's `.env` (e.g. `apps/dispatcher/.env`):

```env
SUPABASE_URL=http://127.0.0.1:54321
SUPABASE_SECRET_KEY=<service_role key from supabase start>
```

Then start the app as usual:

```powershell
cd apps/dispatcher
bun run dev
```

## Troubleshooting

### Docker not running

```
Error: Cannot connect to the Docker daemon
```

Start Docker Desktop and wait for it to be ready, then retry `supabase start`.

### Port conflicts

```
Error: listen tcp 0.0.0.0:54321: bind: address already in use
```

Another instance is already running. Stop it first:

```powershell
supabase stop
supabase start
```

Or change ports in `supabase/config.toml`:

```toml
[api]
port = 54321  # Change to a free port
```

### Forgotten credentials

```powershell
supabase status
```

Prints all URLs and keys for the running instance.

### Reset everything

```powershell
supabase db reset    # Drops DB, reapplies migrations
supabase stop --no-backup && supabase start  # Full clean restart
```

### psql not found

If `psql` isn't installed, you can:
1. Use the Supabase Studio SQL editor at [http://127.0.0.1:54323](http://127.0.0.1:54323)
2. Install PostgreSQL client tools via Scoop: `scoop install postgresql`
3. Use the Docker container directly: `docker exec -it supabase_db_<project> psql -U postgres`
