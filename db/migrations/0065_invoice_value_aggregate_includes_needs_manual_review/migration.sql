-- Expand the "pending" bucket in get_invoice_value_aggregate to also count
-- needs_manual_review. Both ready_for_review and needs_manual_review are
-- waiting on a human, so they belong together in the dashboard's
-- "Pending Review" stat. Without this, needs_manual_review invoices get
-- miscategorized as "Processing".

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
      'value', coalesce(sum(total_amount) filter (where status in ('ready_for_review','needs_manual_review')), 0),
      'count', count(*) filter (where status in ('ready_for_review','needs_manual_review'))
    ),
    'processing',   json_build_object(
      'value', coalesce(sum(total_amount) filter (where status not in ('approved','exported','ready_for_review','needs_manual_review')), 0),
      'count', count(*) filter (where status not in ('approved','exported','ready_for_review','needs_manual_review'))
    )
  ), '{}'::json)
  from invoices
  where uploaded_at >= p_from
    and uploaded_at <= p_to
    and status not in ('failed','cancelled');
$$;
