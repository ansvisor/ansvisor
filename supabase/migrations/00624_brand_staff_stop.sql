-- Stopped by Ansvisor, per brand: staff stop a brand from the staff Accounts
-- page, so nothing that costs runs for it, and only staff start it again.
--
-- 1. `brands.staff_stopped_at` — when staff stopped the brand; null while it
--    isn't. A nullable column with no default is added without rewriting the
--    table.
--
-- 2. Stopping also pauses the brand (`is_active = false`, the customer's own
--    pause, 00020): the daily tracking and every background job already skip
--    a paused brand, and the on-demand tracking refuses it. A check keeps it
--    paused while it is stopped, so no write (the brand's Resume, an API
--    call, a bulk change) can start it again; staff clear the column and
--    resume it in one update. Added NOT VALID, then validated: brands is a
--    small table, and no brand is stopped yet.
--
-- 3. Only the server sets the column. guard_brand_server_columns (00622)
--    refuses `sentiment_enabled` from an end user's JWT; it now refuses
--    `staff_stopped_at` too, on insert and update. The staff page writes
--    with the service role, which bypasses row-level security.
--
-- 4. The staff's log (staff_account_changes, 00618) takes the two new
--    actions, 'brand_stopped' and 'brand_started', as 00622 added its own.
--
-- Schema only (CLAUDE.md rule 2): no backfill; every brand stays as it is.

-- ── 1. brands.staff_stopped_at ────────────────────────────────────────────
ALTER TABLE public.brands
  ADD COLUMN IF NOT EXISTS staff_stopped_at timestamptz;

COMMENT ON COLUMN public.brands.staff_stopped_at IS
  'When Ansvisor staff stopped the brand (nothing that costs runs for it, and it stays paused); null while it is not. Set by Ansvisor staff only (00624).';

-- ── 2. A stopped brand stays paused ───────────────────────────────────────
ALTER TABLE public.brands
  DROP CONSTRAINT IF EXISTS brands_staff_stopped_paused;

ALTER TABLE public.brands
  ADD CONSTRAINT brands_staff_stopped_paused
  CHECK (staff_stopped_at IS NULL OR is_active = false) NOT VALID;

ALTER TABLE public.brands
  VALIDATE CONSTRAINT brands_staff_stopped_paused;

-- ── 3. Guard: server-side only ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.guard_brand_server_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- A role that bypasses row-level security is server-side (the service
  -- role key, migrations, psql); everything else carries an end user's JWT.
  IF (SELECT rolbypassrls FROM pg_catalog.pg_roles WHERE rolname = current_user) THEN
    RETURN NEW;
  END IF;

  IF (TG_OP = 'INSERT' AND (NEW.sentiment_enabled IS DISTINCT FROM true
                            OR NEW.staff_stopped_at IS NOT NULL))
     OR (TG_OP = 'UPDATE' AND (NEW.sentiment_enabled IS DISTINCT FROM OLD.sentiment_enabled
                               OR NEW.staff_stopped_at IS DISTINCT FROM OLD.staff_stopped_at))
  THEN
    RAISE EXCEPTION 'brand column is managed server-side and cannot be set from the client'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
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
    'brand_started'
  )) NOT VALID;

ALTER TABLE public.staff_account_changes
  VALIDATE CONSTRAINT staff_account_changes_action_check;
