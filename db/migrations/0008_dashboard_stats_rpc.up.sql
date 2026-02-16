BEGIN;

CREATE OR REPLACE FUNCTION public.get_dashboard_stats_aggregate()
RETURNS TABLE (
  total_invoices BIGINT,
  processed_today BIGINT,
  pending_review BIGINT,
  approved BIGINT,
  failed BIGINT,
  processing BIGINT,
  queued BIGINT,
  uploaded BIGINT,
  cancelled BIGINT,
  exported BIGINT,
  suspected_duplicates BIGINT,
  email_invoices BIGINT,
  total_amount NUMERIC,
  avg_processing_time_minutes NUMERIC
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT
    COUNT(*)::BIGINT AS total_invoices,
    COUNT(*) FILTER (
      WHERE uploaded_at >= date_trunc('day', now())
    )::BIGINT AS processed_today,
    COUNT(*) FILTER (
      WHERE status = 'ready_for_review'
    )::BIGINT AS pending_review,
    COUNT(*) FILTER (
      WHERE status = 'approved'
    )::BIGINT AS approved,
    COUNT(*) FILTER (
      WHERE status = 'failed'
    )::BIGINT AS failed,
    COUNT(*) FILTER (
      WHERE status = 'processing'
    )::BIGINT AS processing,
    COUNT(*) FILTER (
      WHERE status = 'queued'
    )::BIGINT AS queued,
    COUNT(*) FILTER (
      WHERE status = 'uploaded'
    )::BIGINT AS uploaded,
    COUNT(*) FILTER (
      WHERE status = 'cancelled'
    )::BIGINT AS cancelled,
    COUNT(*) FILTER (
      WHERE status = 'exported'
    )::BIGINT AS exported,
    COUNT(*) FILTER (
      WHERE duplicate_status = 'suspected'
    )::BIGINT AS suspected_duplicates,
    COUNT(*) FILTER (
      WHERE source = 'email'
    )::BIGINT AS email_invoices,
    NULL::NUMERIC AS total_amount,
    NULL::NUMERIC AS avg_processing_time_minutes
  FROM public.invoices
  WHERE org_id = public.current_user_org_id();
$$;

GRANT EXECUTE ON FUNCTION public.get_dashboard_stats_aggregate() TO authenticated;

COMMIT;
