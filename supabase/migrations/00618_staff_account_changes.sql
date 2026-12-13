-- ============================================================================
-- 00618: agency contract plans, set by Ansvisor staff, and the staff's log
-- ============================================================================
-- Ansvisor staff (STAFF_EMAILS, web/src/lib/chat/staff.ts) give a workspace
-- an agency contract plan from the app's staff Accounts page
-- (/dashboard/admin/accounts), without database access: Agency 10 or Agency
-- 25, billed by a subscription set up by hand in Stripe. A contract plan is
-- stored as plan 'enterprise', plan_overrides holding the preset's limits
-- (web/src/lib/agency-plans.ts: Growth's limits and features with the
-- agency's values on top) and contract_plan naming the preset.
--
--   * organizations.contract_plan: the preset, or null. Read with plan:
--     it names the plan only while plan is 'enterprise' (a subscription that
--     ends sets plan back to 'starter' and leaves this as it was).
--   * organizations.agency_plans: whether the workspace's Billing offers the
--     agency plans to buy. Off for everyone; nothing reads or sets it yet
--     (the staff page shows it, read-only, until the agency cards come).
--   * staff_account_changes: who on the staff changed which workspace's
--     contract plan, when, and from what to what (details: before / after).
--     Written and read by the server's service role only: row-level security
--     on with no policies, and the service role may only read and add rows.
--
--   * staff_organizations_by_email(email): the workspaces of the person
--     signed up with that e-mail, for the staff page's search (e-mails live
--     in auth, not on profiles). Service role only.
--
-- Both columns are the server's, as plan and plan_overrides are: the guard
-- (00062, last 00414) refuses them from a signed-in client.
--
-- Schema and functions only (CLAUDE.md rule 2): two columns with a constant
-- default or none, an empty table and its index, and two functions.

alter table public.organizations
  add column if not exists agency_plans boolean not null default false;

alter table public.organizations
  add column if not exists contract_plan text
    constraint organizations_contract_plan_check
    check (contract_plan in ('agency_10', 'agency_25'));

comment on column public.organizations.agency_plans is
  'Whether the workspace''s Billing offers the agency plans (Agency 10, Agency 25) to buy. Set by Ansvisor staff from the staff Accounts page; server only (00618).';

comment on column public.organizations.contract_plan is
  'The agency contract plan staff assigned (agency_10, agency_25), with plan = ''enterprise'' and its limits in plan_overrides (web/src/lib/agency-plans.ts); null otherwise. Names the plan only while plan is ''enterprise''. Server only (00618).';

-- ─── The staff's log ────────────────────────────────────────────────────────

create table if not exists public.staff_account_changes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  staff_email text not null,
  action text not null
    constraint staff_account_changes_action_check
    check (action in ('contract_plan_assigned', 'contract_plan_changed', 'contract_plan_removed')),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists staff_account_changes_org_created_idx
  on public.staff_account_changes (organization_id, created_at desc);

alter table public.staff_account_changes enable row level security;

revoke all on table public.staff_account_changes from anon, authenticated, service_role;
grant select, insert on table public.staff_account_changes to service_role;

comment on table public.staff_account_changes is
  'Ansvisor staff''s changes to a workspace''s contract plan from the staff Accounts page: who, when, what (details: before / after). Service role only, read and insert (00618).';

-- ─── The search by e-mail ───────────────────────────────────────────────────
-- Auth keeps e-mails lower-cased; the lookup is its unique e-mail index's.
create or replace function public.staff_organizations_by_email(p_email text)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select distinct p.organization_id
  from auth.users u
  join public.profiles p on p.id = u.id
  where u.email = lower(trim(p_email))
    and p.organization_id is not null
  limit 20;
$$;

revoke all on function public.staff_organizations_by_email(text) from public, anon, authenticated;
grant execute on function public.staff_organizations_by_email(text) to service_role;

comment on function public.staff_organizations_by_email(text) is
  'The workspaces of the person signed up with this e-mail, for Ansvisor staff''s Accounts page search. Service role only (00618).';

-- ─── The guard: both columns are the server's ───────────────────────────────
-- 00414's guard, with agency_plans and contract_plan the server's too: a
-- member can't give their own workspace a contract plan or the agency plans.
create or replace function public.guard_organization_server_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select rolbypassrls from pg_catalog.pg_roles where rolname = current_user) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.plan is distinct from 'free'
       or new.plan_overrides is not null
       or new.subscription_status is distinct from 'incomplete'
       or new.subscription_ends_at is not null
       or new.stripe_customer_id is not null
       or new.stripe_subscription_id is not null
       or new.anthropic_api_key_encrypted is not null
       or new.anthropic_api_key_last4 is not null
       or new.anthropic_api_key_set_at is not null
       or new.anthropic_api_key_set_by is not null
       or new.legacy_key_grandfathered is distinct from false
       or new.legacy_key_until is not null
       or new.agency_plans is distinct from false
       or new.contract_plan is not null
    then
      raise exception 'organization column is managed server-side and cannot be set from the client'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.plan is distinct from old.plan
     or new.plan_overrides is distinct from old.plan_overrides
     or new.subscription_status is distinct from old.subscription_status
     or new.subscription_ends_at is distinct from old.subscription_ends_at
     or new.stripe_customer_id is distinct from old.stripe_customer_id
     or new.stripe_subscription_id is distinct from old.stripe_subscription_id
     or new.anthropic_api_key_encrypted is distinct from old.anthropic_api_key_encrypted
     or new.anthropic_api_key_last4 is distinct from old.anthropic_api_key_last4
     or new.anthropic_api_key_set_at is distinct from old.anthropic_api_key_set_at
     or new.anthropic_api_key_set_by is distinct from old.anthropic_api_key_set_by
     or new.legacy_key_grandfathered is distinct from old.legacy_key_grandfathered
     or new.legacy_key_until is distinct from old.legacy_key_until
     or new.agency_plans is distinct from old.agency_plans
     or new.contract_plan is distinct from old.contract_plan
  then
    raise exception 'organization column is managed server-side and cannot be set from the client'
      using errcode = '42501';
  end if;

  return new;
end;
$$;
