-- Track saved Excel export files in GCS
CREATE TABLE IF NOT EXISTS excel_exports (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        TEXT NOT NULL,
  filename      TEXT NOT NULL,            -- e.g. "invoices-2026-04-18.xlsx"
  stored_path   TEXT NOT NULL,            -- GCS path
  invoice_ids   TEXT[] NOT NULL DEFAULT '{}',
  invoice_count INT NOT NULL DEFAULT 0,
  total_amount  NUMERIC(14, 2),
  file_size     INT,                      -- bytes
  created_by    TEXT,                     -- user id
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_excel_exports_org_id ON excel_exports (org_id);
CREATE INDEX IF NOT EXISTS idx_excel_exports_created_at ON excel_exports (created_at DESC);

ALTER TABLE excel_exports ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their org exports"
  ON excel_exports FOR SELECT
  USING (org_id = current_setting('app.current_org_id', true));

CREATE POLICY "Users can insert their org exports"
  ON excel_exports FOR INSERT
  WITH CHECK (org_id = current_setting('app.current_org_id', true));

CREATE POLICY "Users can delete their org exports"
  ON excel_exports FOR DELETE
  USING (org_id = current_setting('app.current_org_id', true));
