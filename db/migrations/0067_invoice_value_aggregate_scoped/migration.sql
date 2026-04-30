-- 0067_invoice_value_aggregate_scoped
--
-- get_invoice_value_aggregate previously aggregated across all orgs because
-- the dashboard route called it via the service-role client, which bypasses
-- RLS, and the RPC body had no org filter. Result: every signed-in user saw
-- the dashboard tile populated with platform-wide totals.
--
-- Add a required p_org_id parameter and filter inside the function so the
-- caller cannot accidentally request a cross-tenant aggregate. We also drop
-- the previous (p_from, p_to) signature to force every call site to pass
-- p_org_id — leaving the old signature as a fallback would silently keep the
-- leak open.

drop function if exists get_invoice_value_aggregate(timestamptz, timestamptz);

create or replace function get_invoice_value_aggregate(
  p_org_id uuid,
  p_from   timestamptz,
  p_to     timestamptz
)
returns json
language sql
stable
security invoker
as $$
  select coalesce(json_build_object(
    'totalValue',   coalesce(sum(total_amount), 0),
    'totalCount',   count(*),
    'approved',     json_build_object(
      'value', coalesce(sum(total_amount) filter (where status in ('approved','exported')), 0),
      'count', count(*) filter (where status in ('approved','exported'))
    ),
    'pending',      json_build_object(
      'value', coalesce(sum(total_amount) filter (where status in ('ready_for_review','needs_manual_review')), 0),
      'count', count(*) filter (where status in ('ready_for_review','needs_manual_review'))
    ),
    'processing',   json_build_object(
      'value', coalesce(sum(total_amount) filter (where status not in ('approved','exported','ready_for_review','needs_manual_review')), 0),
      'count', count(*) filter (where status not in ('approved','exported','ready_for_review','needs_manual_review'))
    )
  ), '{}'::json)
  from invoices
  where org_id = p_org_id
    and uploaded_at >= p_from
    and uploaded_at <= p_to
    and status not in ('failed','cancelled');
$$;
