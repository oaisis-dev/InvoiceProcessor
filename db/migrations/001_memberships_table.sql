-- ---------------------------------------------------------------------------
-- Multi-org membership migration — Phase A (additive, backwards-compatible)
--
-- Introduces user_organization_memberships so one user can belong to many
-- organizations. Keeps users.org_id / users.role / users.location_id in
-- place and in sync during the transition. Phase B (later) will drop those
-- columns once all call sites read from memberships only.
--
-- Apply via Supabase SQL editor.
-- ---------------------------------------------------------------------------

begin;

-- 1. Table ------------------------------------------------------------------

create table if not exists public.user_organization_memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  role text not null check (role in ('admin','manager','staff')),
  location_id uuid references public.locations(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, org_id)
);

create index if not exists idx_memberships_user_id
  on public.user_organization_memberships (user_id)
  where is_active = true;

create index if not exists idx_memberships_org_id
  on public.user_organization_memberships (org_id)
  where is_active = true;

-- updated_at trigger ---------------------------------------------------------

create or replace function public.touch_memberships_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_memberships_touch_updated_at
  on public.user_organization_memberships;

create trigger trg_memberships_touch_updated_at
  before update on public.user_organization_memberships
  for each row execute function public.touch_memberships_updated_at();

-- 2. Backfill from existing users table -------------------------------------

insert into public.user_organization_memberships
  (user_id, org_id, role, location_id, is_active, created_at, updated_at)
select
  u.id,
  u.org_id,
  u.role,
  u.location_id,
  u.is_active,
  u.created_at,
  u.updated_at
from public.users u
where u.org_id is not null
on conflict (user_id, org_id) do nothing;

-- 3. Helper view — active memberships with org info -------------------------

create or replace view public.v_user_memberships as
select
  m.id               as membership_id,
  m.user_id,
  m.org_id,
  m.role,
  m.location_id,
  m.is_active,
  o.name             as org_name,
  o.slug             as org_slug,
  o.workspace_type   as org_workspace_type,
  o.logo_url         as org_logo_url,
  m.created_at,
  m.updated_at
from public.user_organization_memberships m
join public.organizations o on o.id = m.org_id
where m.is_active = true;

-- 4. RLS --------------------------------------------------------------------

alter table public.user_organization_memberships enable row level security;

-- Users can read every membership in any org they themselves belong to.
-- This matches the members-page use case: seeing your org's full roster.
drop policy if exists "memberships_read_own"
  on public.user_organization_memberships;
drop policy if exists "memberships_read_org"
  on public.user_organization_memberships;

-- Split into two clauses to avoid self-reference (which would trigger
-- infinite RLS recursion): own memberships via users.id, plus all
-- memberships in the user's currently-active org via users.org_id.
create policy "memberships_read_org"
  on public.user_organization_memberships
  for select
  using (
    user_id = (
      select u.id from public.users u
      where u.external_id = auth.jwt() ->> 'sub'
         or u.clerk_dev_id = auth.jwt() ->> 'sub'
         or u.clerk_prod_id = auth.jwt() ->> 'sub'
      limit 1
    )
    or
    org_id = (
      select u.org_id from public.users u
      where u.external_id = auth.jwt() ->> 'sub'
         or u.clerk_dev_id = auth.jwt() ->> 'sub'
         or u.clerk_prod_id = auth.jwt() ->> 'sub'
      limit 1
    )
  );

-- Service role bypasses RLS automatically — no separate policy needed.

-- 5. Grants -----------------------------------------------------------------
-- PostgREST uses the `authenticator` role which inherits from these.

grant select, insert, update, delete
  on public.user_organization_memberships
  to authenticated, service_role;
grant select on public.user_organization_memberships to anon;
grant select on public.v_user_memberships to authenticated, service_role;

commit;
