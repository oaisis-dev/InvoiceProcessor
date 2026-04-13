-- ---------------------------------------------------------------------------
-- Multi-org Phase A — replace provisioning + invitation RPCs.
--
-- These REPLACE the existing provision_new_account and
-- claim_organization_invitation functions. Matches the current definitions
-- exactly, with two changes:
--
--   1. Adds an upsert into user_organization_memberships after the user is
--      created/updated.
--   2. Removes the "already in another workspace" guards from
--      claim_organization_invitation — those blocked multi-org membership.
--
-- Apply via Supabase SQL editor AFTER 0053_memberships_table.sql.
-- ---------------------------------------------------------------------------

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
declare
  v_org_id uuid;
  v_location_id uuid;
  v_user_id uuid;
  v_org_name text;
  v_slug text;
  v_domain text;
begin
  -- Derive org name from email domain (matches existing behaviour).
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

  -- NEW: record the membership row.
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

  -- Expire any stale pending invitations for this email.
  update public.organization_invitations as invitations
  set status = 'expired'
  where invitations.status = 'pending'
    and invitations.expires_at < now()
    and lower(invitations.email) = v_normalized_email;

  -- Lock + load the target invitation.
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

  -- Find any existing user record for this Clerk identity.
  select *
  into v_existing_identity
  from public.users as users_table
  where users_table.external_id = p_clerk_user_id
     or users_table.clerk_dev_id = p_clerk_user_id
     or users_table.clerk_prod_id = p_clerk_user_id
  order by users_table.is_active desc, users_table.created_at asc
  limit 1
  for update;

  -- NOTE: Previously this function raised:
  --   "This Clerk account is already provisioned for a workspace."
  --   "This email address is already provisioned for another workspace."
  --   "This Clerk account is already linked to another workspace."
  -- Those guards enforced "one user = one org". They are intentionally
  -- removed here: accepting an invitation from a second org is exactly
  -- what multi-org membership is for.

  -- Resolve the default location for the invited org.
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
    -- User already exists. DO NOT overwrite their org_id/role/location_id —
    -- that would yank them out of their currently-active org. Just ensure
    -- their Clerk identity columns are bound and they are active, then add
    -- the new org as an additional membership below.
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
    -- No user for this Clerk identity yet. See if there's a previously
    -- deactivated user in the invited org with this email we can revive.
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
      -- Brand new user. Their first org becomes their active org
      -- (users.org_id). Additional orgs will come via memberships only.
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

  -- NEW: upsert the membership row for (member, invited org).
  insert into public.user_organization_memberships
    (user_id, org_id, role, location_id, is_active)
  values
    (v_member_id, v_invitation.org_id, v_invitation.role, v_default_location_id, true)
  on conflict (user_id, org_id) do update
    set role = excluded.role,
        location_id = excluded.location_id,
        is_active = true;

  -- Mark invitation accepted.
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
