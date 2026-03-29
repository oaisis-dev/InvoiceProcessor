BEGIN;

-- ---------------------------------------------------------------------------
-- Spend by period: time-series spend aggregation for approved/exported invoices
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_spend_by_period(
  p_interval TEXT,
  p_start    DATE,
  p_end      DATE
)
RETURNS TABLE (
  period_start  TIMESTAMPTZ,
  invoice_count BIGINT,
  total_amount  NUMERIC
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF p_interval NOT IN ('day', 'week', 'month') THEN
    RAISE EXCEPTION 'Invalid interval: %. Must be day, week, or month.', p_interval;
  END IF;

  RETURN QUERY
  SELECT
    date_trunc(p_interval, i.invoice_date)  AS period_start,
    COUNT(*)::BIGINT                        AS invoice_count,
    COALESCE(SUM(i.total_amount), 0)        AS total_amount
  FROM public.invoices i
  WHERE i.org_id = public.current_user_org_id()
    AND i.status IN ('approved', 'exported')
    AND i.invoice_date IS NOT NULL
    AND i.invoice_date BETWEEN p_start AND p_end
  GROUP BY 1
  ORDER BY 1;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_spend_by_period(TEXT, DATE, DATE) TO authenticated;

-- ---------------------------------------------------------------------------
-- Spend by vendor: top N vendors by total spend
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_spend_by_vendor(
  p_start DATE,
  p_end   DATE,
  p_limit INT DEFAULT 10
)
RETURNS TABLE (
  vendor_name   TEXT,
  invoice_count BIGINT,
  total_amount  NUMERIC,
  pct_of_total  NUMERIC
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH vendor_totals AS (
    SELECT
      COALESCE(i.vendor_name, 'Unknown') AS vendor_name,
      COUNT(*)::BIGINT                   AS invoice_count,
      COALESCE(SUM(i.total_amount), 0)   AS total_amount
    FROM public.invoices i
    WHERE i.org_id = public.current_user_org_id()
      AND i.status IN ('approved', 'exported')
      AND i.invoice_date IS NOT NULL
      AND i.invoice_date BETWEEN p_start AND p_end
    GROUP BY COALESCE(i.vendor_name, 'Unknown')
  )
  SELECT
    vt.vendor_name,
    vt.invoice_count,
    vt.total_amount,
    CASE
      WHEN SUM(vt.total_amount) OVER () = 0 THEN 0
      ELSE ROUND(vt.total_amount * 100.0 / SUM(vt.total_amount) OVER (), 1)
    END AS pct_of_total
  FROM vendor_totals vt
  ORDER BY vt.total_amount DESC
  LIMIT p_limit;
$$;

GRANT EXECUTE ON FUNCTION public.get_spend_by_vendor(DATE, DATE, INT) TO authenticated;

-- ---------------------------------------------------------------------------
-- Processing metrics by period: volume, avg time, failures
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_processing_metrics_by_period(
  p_interval TEXT,
  p_start    DATE,
  p_end      DATE
)
RETURNS TABLE (
  period_start           TIMESTAMPTZ,
  processed_count        BIGINT,
  avg_processing_minutes NUMERIC,
  failed_count           BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF p_interval NOT IN ('day', 'week', 'month') THEN
    RAISE EXCEPTION 'Invalid interval: %. Must be day, week, or month.', p_interval;
  END IF;

  RETURN QUERY
  SELECT
    date_trunc(p_interval, i.created_at)  AS period_start,
    COUNT(*) FILTER (
      WHERE pj.status = 'completed'
    )::BIGINT                             AS processed_count,
    ROUND(
      AVG(
        EXTRACT(EPOCH FROM pj.completed_at - pj.started_at) / 60.0
      ) FILTER (
        WHERE pj.status = 'completed'
          AND pj.completed_at IS NOT NULL
          AND pj.started_at IS NOT NULL
      ),
      1
    )                                     AS avg_processing_minutes,
    COUNT(*) FILTER (
      WHERE pj.status = 'failed'
    )::BIGINT                             AS failed_count
  FROM public.processing_jobs pj
  JOIN public.invoices i ON i.id = pj.invoice_id
  WHERE i.org_id = public.current_user_org_id()
    AND i.created_at >= p_start::TIMESTAMPTZ
    AND i.created_at < (p_end + INTERVAL '1 day')::TIMESTAMPTZ
  GROUP BY 1
  ORDER BY 1;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_processing_metrics_by_period(TEXT, DATE, DATE) TO authenticated;

COMMIT;
