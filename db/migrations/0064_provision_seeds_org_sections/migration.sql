-- =============================================================================
-- 0064_provision_seeds_org_sections
-- =============================================================================
--
-- Bug: orgs created via `provision_new_account` (the onboarding RPC) and
-- `claim_organization_invitation` (the invitation-acceptance RPC, when
-- creating a brand-new org) had zero rows inserted into `org_sections`.
-- The form on /invoices/review derives its sections from
-- `org_sections` — with none, ReviewFormPanel renders no fields and the
-- form appears completely empty even when the underlying invoice has
-- vendor_name / invoice_number / invoice_date populated.
--
-- 0061_org_sections seeded the three system rows (header / summary /
-- line_item) per org BUT only for orgs that existed at migration time.
-- Every org provisioned after 0061 shipped is missing those rows.
--
-- Fix: rewrite `provision_new_account` (preserving the 0063 ambiguity
-- fix) so it also INSERTs the three system rows immediately after the
-- organization row is created. ON CONFLICT DO NOTHING keeps the call
-- idempotent for re-runs, matching the seed pattern in 0061.
--
-- Backfill: separate INSERT at the bottom seeds any existing orgs that
-- still have zero org_sections rows, so the dashboard works for accounts
-- created between 0061 shipping and this fix landing.
-- =============================================================================

begin;

create or replace function public.provision_new_account(
  p_email text,
  p_display_name text,
  p_clerk_user_id text,
  p_identity_column text
)
returns table(org_id uuid, location_id uuid, user_id uuid)
language plpgsql
as $function$
#variable_conflict use_column
declare
  v_org_id uuid;
  v_location_id uuid;
  v_user_id uuid;
  v_org_name text;
  v_slug text;
  v_domain text;
begin
  v_domain := split_part(p_email, '@', 2);
  v_org_name := initcap(split_part(v_domain, '.', 1));
  v_slug := lower(split_part(v_domain, '.', 1)) || '-' || substr(gen_random_uuid()::text, 1, 8);

  insert into public.organizations (name, slug)
  values (v_org_name, v_slug)
  returning id into v_org_id;

  insert into public.locations (org_id, name)
  values (v_org_id, 'Main')
  returning id into v_location_id;

  insert into public.org_sections (org_id, key, display_name, sort_order, is_system)
  values
    (v_org_id, 'header',    'Header',     10, true),
    (v_org_id, 'summary',   'Summary',    20, true),
    (v_org_id, 'line_item', 'Line Items', 30, true)
  on conflict do nothing;

  if p_identity_column = 'clerk_prod_id' then
    insert into public.users (org_id, location_id, email, display_name, role, external_id, clerk_prod_id)
    values (v_org_id, v_location_id, p_email, p_display_name, 'admin', p_clerk_user_id, p_clerk_user_id)
    returning id into v_user_id;
  else
    insert into public.users (org_id, location_id, email, display_name, role, external_id, clerk_dev_id)
    values (v_org_id, v_location_id, p_email, p_display_name, 'admin', p_clerk_user_id, p_clerk_user_id)
    returning id into v_user_id;
  end if;

  insert into public.user_organization_memberships
    (user_id, org_id, role, location_id, is_active)
  values
    (v_user_id, v_org_id, 'admin', v_location_id, true)
  on conflict (user_id, org_id) do update
    set role = excluded.role,
        location_id = excluded.location_id,
        is_active = true;

  return query select v_org_id, v_location_id, v_user_id;
end;
$function$;

-- Backfill any existing org missing the system rows.
insert into public.org_sections (org_id, key, display_name, sort_order, is_system)
select o.id, s.key, s.display_name, s.sort_order, true
from public.organizations o
cross join (values
  ('header',    'Header',     10),
  ('summary',   'Summary',    20),
  ('line_item', 'Line Items', 30)
) as s(key, display_name, sort_order)
where not exists (
  select 1 from public.org_sections existing
  where existing.org_id = o.id
)
on conflict do nothing;

commit;
