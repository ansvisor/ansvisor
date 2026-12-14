-- Stopped by Ansvisor, per account: staff stop a whole workspace from the
-- staff Accounts page, so nothing that costs runs for it, and start it
-- again. For an account no Stripe subscription runs for (an Enterprise set
-- up by hand): one Stripe bills is stopped in Stripe instead.
--
-- 1. Stopping sets the workspace's subscription_status to 'canceled', the
--    read-only workspace every check already knows (isSubscriptionActive):
--    no tracking, AI, agent or paid nightly work, its data still readable,
--    and its people are offered a plan. Two columns say staff did it, and
--    what it was before:
--    - `organizations.staff_stopped_at` — when staff stopped it; null
--      while they haven't.
--    - `organizations.staff_stopped_status` — its subscription_status
--      before ('active' or 'trialing'), which starting again puts back.
--    Nullable columns with no default are added without rewriting the
--    table.
--
-- 2. A check keeps the two set together, and the status one of the two a
--    stop is taken from. Added NOT VALID, then validated: organizations is
--    a small table, and no account is stopped yet.
--
-- 3. Only the server sets the columns. guard_organization_server_columns
--    (00618) refuses them from an end user's JWT too, on insert and update.
--    The staff page writes with the service role, which bypasses row-level
--    security.
--
-- 4. The staff's log (staff_account_changes, 00618) takes the two new
--    actions, 'account_stopped' and 'account_started', as 00624 added its
--    own.
--
-- Schema only (CLAUDE.md rule 2): no backfill; every account stays as it is.

-- ── 1. organizations.staff_stopped_at, staff_stopped_status ───────────────
ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS staff_stopped_at timestamptz,
  ADD COLUMN IF NOT EXISTS staff_stopped_status text;

COMMENT ON COLUMN public.organizations.staff_stopped_at IS
  'When Ansvisor staff stopped the account (its subscription_status set to canceled: read-only, nothing that costs runs); null while it is not. Set by Ansvisor staff only (00625).';

COMMENT ON COLUMN public.organizations.staff_stopped_status IS
  'The subscription_status the account had when Ansvisor staff stopped it, put back when they start it again; null while it is not stopped (00625).';

-- ── 2. Set together, from a running status ────────────────────────────────
ALTER TABLE public.organizations
  DROP CONSTRAINT IF EXISTS organizations_staff_stopped_check;

ALTER TABLE public.organizations
  ADD CONSTRAINT organizations_staff_stopped_check
  CHECK (
    (staff_stopped_at IS NULL AND staff_stopped_status IS NULL)
    -- IS NOT NULL first: a NULL status would make IN unknown, which a check lets through.
    OR (staff_stopped_at IS NOT NULL
        AND staff_stopped_status IS NOT NULL
        AND staff_stopped_status IN ('active', 'trialing'))
  ) NOT VALID;

ALTER TABLE public.organizations
  VALIDATE CONSTRAINT organizations_staff_stopped_check;

-- ── 3. Guard: server-side only ────────────────────────────────────────────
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
       or new.staff_stopped_at is not null
       or new.staff_stopped_status is not null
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
     or new.staff_stopped_at is distinct from old.staff_stopped_at
     or new.staff_stopped_status is distinct from old.staff_stopped_status
  then
    raise exception 'organization column is managed server-side and cannot be set from the client'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- ── 4. The staff's log ────────────────────────────────────────────────────
ALTER TABLE public.staff_account_changes
  DROP CONSTRAINT IF EXISTS staff_account_changes_action_check;

ALTER TABLE public.staff_account_changes
  ADD CONSTRAINT staff_account_changes_action_check
  CHECK (action IN (
    'contract_plan_assigned',
    'contract_plan_changed',
    'contract_plan_removed',
    'agency_plans_turned_on',
    'agency_plans_turned_off',
    'brand_sentiment_turned_off',
    'brand_sentiment_turned_on',
    'brand_stopped',
    'brand_started',
    'account_stopped',
    'account_started'
  )) NOT VALID;

ALTER TABLE public.staff_account_changes
  VALIDATE CONSTRAINT staff_account_changes_action_check;
