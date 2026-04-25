-- =============================================================================
-- 0063_fix_provision_rpc_ambiguity
-- =============================================================================
--
-- Fixes Postgres 42702 ("column reference is ambiguous") thrown by
-- provision_new_account and claim_organization_invitation when they upsert
-- into public.user_organization_memberships.
--
-- 0054 added the memberships upsert. The OUT parameters declared by
-- `RETURNS TABLE(org_id uuid, location_id uuid, user_id uuid)` collide with
-- the same-named columns on user_organization_memberships, so the bare
-- references inside `INSERT ... ON CONFLICT (user_id, org_id) DO UPDATE
-- SET location_id = excluded.location_id ...` resolve to neither
-- unambiguously and the function aborts. Result: every onboarding POST and
-- every invitation claim has been failing with HTTP 500 since 0054 shipped.
--
-- Fix: re-create both functions with the bodies otherwise unchanged from
-- 0054, but prefixed with `#variable_conflict use_column` so PL/pgSQL
-- resolves bare names as columns first. The OUT parameters are still set
-- via the explicit local variables (v_org_id, v_location_id, v_user_id),
-- so the resolution change is safe — no body line refers to a bare
-- `org_id` / `location_id` / `user_id` and means the parameter.
-- =============================================================================

begin;

-- ===========================================================================
-- provision_new_account
-- ===========================================================================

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

-- ===========================================================================
-- claim_organization_invitation
-- ===========================================================================

create or replace function public.claim_organization_invitation(
  p_invitation_id uuid,
  p_email text,
  p_display_name text,
  p_clerk_user_id text,
  p_identity_column text
)
returns table(invitation_id uuid, org_id uuid, role text, member_id uuid)
language plpgsql
set search_path to 'public'
as $function$
#variable_conflict use_column
declare
  v_normalized_email text := lower(trim(p_email));
  v_invitation public.organization_invitations%rowtype;
  v_existing_identity public.users%rowtype;
  v_inactive_membership public.users%rowtype;
  v_default_location_id uuid;
  v_member_id uuid;
begin
  if p_identity_column not in ('clerk_dev_id', 'clerk_prod_id') then
    raise exception 'Unsupported identity column: %', p_identity_column;
  end if;

  update public.organization_invitations as invitations
  set status = 'expired'
  where invitations.status = 'pending'
    and invitations.expires_at < now()
    and lower(invitations.email) = v_normalized_email;

  select *
  into v_invitation
  from public.organization_invitations as invitations
  where invitations.id = p_invitation_id
    and lower(invitations.email) = v_normalized_email
    and invitations.status = 'pending'
  for update;

  if not found then
    raise exception 'That invitation is no longer available.';
  end if;

  select *
  into v_existing_identity
  from public.users as users_table
  where users_table.external_id = p_clerk_user_id
     or users_table.clerk_dev_id = p_clerk_user_id
     or users_table.clerk_prod_id = p_clerk_user_id
  order by users_table.is_active desc, users_table.created_at asc
  limit 1
  for update;

  select locations.id
  into v_default_location_id
  from public.locations as locations
  where locations.org_id = v_invitation.org_id
    and locations.is_default = true
  limit 1
  for update;

  if v_default_location_id is null then
    raise exception 'The invited organization is missing a default location.';
  end if;

  if v_existing_identity.id is not null then
    update public.users as users_table
    set email = v_normalized_email,
        display_name = coalesce(nullif(p_display_name, ''), users_table.display_name),
        is_active = true,
        external_id = coalesce(users_table.external_id, p_clerk_user_id),
        clerk_dev_id = case
          when p_identity_column = 'clerk_dev_id' then p_clerk_user_id
          else users_table.clerk_dev_id
        end,
        clerk_prod_id = case
          when p_identity_column = 'clerk_prod_id' then p_clerk_user_id
          else users_table.clerk_prod_id
        end
    where users_table.id = v_existing_identity.id
    returning users_table.id into v_member_id;
  else
    select *
    into v_inactive_membership
    from public.users as users_table
    where users_table.org_id = v_invitation.org_id
      and lower(users_table.email) = v_normalized_email
      and users_table.is_active = false
    order by users_table.updated_at desc, users_table.created_at desc
    limit 1
    for update;

    if found then
      update public.users as users_table
      set email = v_normalized_email,
          display_name = p_display_name,
          role = v_invitation.role,
          location_id = v_default_location_id,
          is_active = true,
          external_id = p_clerk_user_id,
          clerk_dev_id = case
            when p_identity_column = 'clerk_dev_id' then p_clerk_user_id
            else users_table.clerk_dev_id
          end,
          clerk_prod_id = case
            when p_identity_column = 'clerk_prod_id' then p_clerk_user_id
            else users_table.clerk_prod_id
          end
      where users_table.id = v_inactive_membership.id
      returning users_table.id into v_member_id;
    else
      insert into public.users (
        org_id,
        location_id,
        email,
        display_name,
        role,
        is_active,
        external_id,
        clerk_dev_id,
        clerk_prod_id
      )
      values (
        v_invitation.org_id,
        v_default_location_id,
        v_normalized_email,
        p_display_name,
        v_invitation.role,
        true,
        p_clerk_user_id,
        case when p_identity_column = 'clerk_dev_id' then p_clerk_user_id else null end,
        case when p_identity_column = 'clerk_prod_id' then p_clerk_user_id else null end
      )
      returning id into v_member_id;
    end if;
  end if;

  insert into public.user_organization_memberships
    (user_id, org_id, role, location_id, is_active)
  values
    (v_member_id, v_invitation.org_id, v_invitation.role, v_default_location_id, true)
  on conflict (user_id, org_id) do update
    set role = excluded.role,
        location_id = excluded.location_id,
        is_active = true;

  update public.organization_invitations as invitations
  set status = 'accepted',
      accepted_at = now(),
      revoked_at = null
  where invitations.id = v_invitation.id;

  return query
  select
    v_invitation.id,
    v_invitation.org_id,
    v_invitation.role,
    v_member_id;
end;
$function$;

commit;
