-- Sentiment analysis, per brand: Ansvisor staff can turn it off for a brand.
--
-- 1. `brands.sentiment_enabled` — bool, default true (every brand as today).
--    Off, tracking asks no model for an answer's sentiment: the answer is
--    saved neutral, as one that doesn't name the brand, and the app hides
--    sentiment for the brand. A constant default adds the column without
--    rewriting the table.
--
-- 2. Only the server sets it. The brands UPDATE policy lets an org's admins
--    and managers rewrite any column, and a policy cannot say "this column may
--    not change" (WITH CHECK sees only the new row). A BEFORE trigger sees
--    both rows, as organizations' server columns do (00062): a request with an
--    end user's JWT can't turn it off, on insert or update; the staff page
--    writes it with the service role, which bypasses row-level security.
--
-- 3. The staff's log (staff_account_changes, 00618) takes the two new
--    actions, so who turned a brand's sentiment off or on, and when, is kept
--    with the workspace's other staff changes. One check constraint replaced
--    on a small table, added NOT VALID and then validated, as 00621 does.

-- ── 1. brands.sentiment_enabled ───────────────────────────────────────────
ALTER TABLE public.brands
  ADD COLUMN IF NOT EXISTS sentiment_enabled boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.brands.sentiment_enabled IS
  'Off: tracking analyses no sentiment for the brand (answers saved neutral) and the app hides it. Set by Ansvisor staff only.';

-- ── 2. Guard: server-side only ────────────────────────────────────────────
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

  IF (TG_OP = 'INSERT' AND NEW.sentiment_enabled IS DISTINCT FROM true)
     OR (TG_OP = 'UPDATE' AND NEW.sentiment_enabled IS DISTINCT FROM OLD.sentiment_enabled)
  THEN
    RAISE EXCEPTION 'brand column is managed server-side and cannot be set from the client'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS brands_guard_server_columns ON public.brands;

CREATE TRIGGER brands_guard_server_columns
  BEFORE INSERT OR UPDATE ON public.brands
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_brand_server_columns();

-- ── 3. The staff's log ────────────────────────────────────────────────────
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
    'brand_sentiment_turned_on'
  )) NOT VALID;

ALTER TABLE public.staff_account_changes
  VALIDATE CONSTRAINT staff_account_changes_action_check;
