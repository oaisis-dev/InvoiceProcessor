-- ---------------------------------------------------------------------------
-- Add organizations.domain — soft-enforced domain hint for invites.
--
-- When present, the invite form warns admins if an invited email falls
-- outside the org's declared domain. Admins may override and send anyway
-- (external accountants, contractors, etc.).
--
-- Apply via Supabase SQL editor.
-- ---------------------------------------------------------------------------

begin;

alter table public.organizations
  add column if not exists domain text;

create index if not exists idx_organizations_domain
  on public.organizations (domain)
  where domain is not null;

-- Backfill: for each org, if the earliest admin's email uses a non-personal
-- domain, set it as the org's domain. Personal email providers are skipped
-- so individual workspaces don't get misleading "@gmail.com" domains.

with personal_domains as (
  select unnest(array[
    'gmail.com','googlemail.com','outlook.com','hotmail.com','live.com',
    'msn.com','icloud.com','me.com','mac.com','yahoo.com','ymail.com',
    'aol.com','proton.me','protonmail.com'
  ]) as d
),
first_admin_domain as (
  select distinct on (u.org_id)
    u.org_id,
    lower(split_part(u.email, '@', 2)) as domain
  from public.users u
  where u.role = 'admin'
    and u.is_active = true
    and u.email is not null
  order by u.org_id, u.created_at asc
)
update public.organizations o
set domain = fad.domain
from first_admin_domain fad
where o.id = fad.org_id
  and o.domain is null
  and fad.domain is not null
  and fad.domain <> ''
  and fad.domain not in (select d from personal_domains);

commit;
