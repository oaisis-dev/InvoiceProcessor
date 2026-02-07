from pathlib import Path

REPO_BACKEND_ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS_DIR = REPO_BACKEND_ROOT / "db" / "migrations"
UP_MIGRATION = MIGRATIONS_DIR / "0001_mvp_baseline.up.sql"
DOWN_MIGRATION = MIGRATIONS_DIR / "0001_mvp_baseline.down.sql"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8").lower()


def test_migration_files_exist() -> None:
    assert UP_MIGRATION.exists(), f"Missing migration file: {UP_MIGRATION}"
    assert DOWN_MIGRATION.exists(), f"Missing rollback file: {DOWN_MIGRATION}"


def test_up_migration_creates_required_tables() -> None:
    sql = _read(UP_MIGRATION)
    for table in (
        "organizations",
        "locations",
        "users",
        "invoices",
        "invoice_line_items",
        "vendor_rules",
        "processing_jobs",
        "audit_logs",
    ):
        assert f"create table if not exists {table}" in sql


def test_up_migration_has_status_and_role_constraints() -> None:
    sql = _read(UP_MIGRATION)
    assert "check (role in ('admin', 'manager', 'staff'))" in sql
    assert (
        "check (status in ('uploaded', 'queued', 'processing', 'ready_for_review', 'failed', 'cancelled', 'approved', 'exported'))"
        in sql
    )
    assert "check (source in ('web_upload', 'email'))" in sql
    assert "check (status in ('pending', 'running', 'completed', 'failed'))" in sql


def test_up_migration_has_processing_stage_constraints() -> None:
    sql = _read(UP_MIGRATION)
    assert (
        "check (processing_stage is null or processing_stage in ('ocr', 'extraction', 'validation', 'classification'))"
        in sql
    )
    assert "check (stage is null or stage in ('ocr', 'extraction', 'validation', 'classification', 'export'))" in sql


def test_up_migration_has_key_indexes() -> None:
    sql = _read(UP_MIGRATION)
    for index in (
        "idx_locations_org_id",
        "idx_users_org_id",
        "idx_invoices_org_id",
        "idx_invoices_org_status",
        "idx_invoices_org_vendor_name",
        "idx_invoices_org_invoice_date_desc",
        "idx_invoices_org_invoice_number",
        "idx_invoice_line_items_invoice_id",
        "idx_vendor_rules_org_vendor_name_unique",
        "idx_processing_jobs_invoice_id",
        "idx_audit_logs_org_created_at_desc",
        "idx_audit_logs_resource",
    ):
        assert f"create index if not exists {index}" in sql or f"create unique index if not exists {index}" in sql


def test_up_migration_enables_rls_on_tenant_tables() -> None:
    sql = _read(UP_MIGRATION)
    for table in ("locations", "users", "invoices", "vendor_rules", "audit_logs", "processing_jobs", "invoice_line_items"):
        assert f"alter table {table} enable row level security;" in sql


def test_down_migration_drops_tables() -> None:
    sql = _read(DOWN_MIGRATION)
    for table in (
        "audit_logs",
        "processing_jobs",
        "vendor_rules",
        "invoice_line_items",
        "invoices",
        "users",
        "locations",
        "organizations",
    ):
        assert f"drop table if exists {table}" in sql
