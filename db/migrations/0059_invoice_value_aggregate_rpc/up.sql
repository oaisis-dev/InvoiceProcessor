-- Aggregate invoice values by date range in a single SQL call.
-- Returns total/approved/pending/processing value + count.
-- RLS is enforced because the caller's JWT scopes the query.

create or replace function get_invoice_value_aggregate(
  p_from timestamptz,
  p_to   timestamptz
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
      'value', coalesce(sum(total_amount) filter (where status = 'ready_for_review'), 0),
      'count', count(*) filter (where status = 'ready_for_review')
    ),
    'processing',   json_build_object(
      'value', coalesce(sum(total_amount) filter (where status not in ('approved','exported','ready_for_review')), 0),
      'count', count(*) filter (where status not in ('approved','exported','ready_for_review'))
    )
  ), '{}'::json)
  from invoices
  where uploaded_at >= p_from
    and uploaded_at <= p_to
    and status not in ('failed','cancelled');
$$;
