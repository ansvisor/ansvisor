-- ============================================================================
-- 00627: a brand's daily tracking time zone
-- ============================================================================
-- Every brand was tracked in one batch at 02:00 UTC (05:00 Istanbul, 21:00
-- New York), so the queue stretched over hours and a brand's "night" could be
-- its customer's afternoon. Now each brand can run at about 03:00 in its own
-- time zone: US, European and Asian brands run at different hours, and every
-- customer has fresh answers by their morning.
--
-- 1. `brands.tracking_time_zone` — the IANA time zone the brand's daily run
--    follows (Settings › Brands › a brand). Null keeps the brand in the 02:00
--    UTC batch, as before: existing brands need no backfill. Checked like a
--    person's time zone (00468): a format check here, and a trigger that asks
--    the database's own list of zones, so "Europe/Nowhere" is refused. Admins
--    and managers set it, like every brand setting (the brands UPDATE policy).
--
-- 2. `brands.daily_tracking_at` — when the hourly scheduler last started the
--    brand's daily run (server lib/tracking-schedule.js). It is the run's
--    claim: an update that sets it only while it is older than the brand's
--    local day, so a second server, a repeated hour or a changed zone never
--    starts the same day twice. Null until the first such run.
--
-- 3. Only the server sets `daily_tracking_at`: guard_brand_server_columns
--    (00622, 00624) refuses it from an end user's JWT too, on insert and
--    update. The scheduler writes with the service role.
--
-- Schema only (CLAUDE.md rule 2): two nullable columns with no default are
-- added without rewriting the table, and no row is changed.

-- ── 1. brands.tracking_time_zone ──────────────────────────────────────────
ALTER TABLE public.brands
  ADD COLUMN IF NOT EXISTS tracking_time_zone text
    CONSTRAINT brands_tracking_time_zone_format CHECK (
      tracking_time_zone IS NULL
      OR (
        char_length(tracking_time_zone) BETWEEN 1 AND 64
        AND tracking_time_zone ~ '^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)*$'
      )
    );

COMMENT ON COLUMN public.brands.tracking_time_zone IS
  'The IANA time zone the brand''s daily tracking follows: it runs at about 03:00 there. Null = the 02:00 UTC batch (00627).';

-- The format check above can't ask the database's own list of zones; this
-- does, so a name that only looks like a zone is refused.
CREATE OR REPLACE FUNCTION public.check_brand_tracking_time_zone()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.tracking_time_zone IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = NEW.tracking_time_zone
     )
  THEN
    RAISE EXCEPTION 'brand tracking time zone is not one the database knows'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS brands_check_tracking_time_zone ON public.brands;
CREATE TRIGGER brands_check_tracking_time_zone
  BEFORE INSERT OR UPDATE OF tracking_time_zone ON public.brands
  FOR EACH ROW EXECUTE FUNCTION public.check_brand_tracking_time_zone();

-- ── 2. brands.daily_tracking_at ───────────────────────────────────────────
ALTER TABLE public.brands
  ADD COLUMN IF NOT EXISTS daily_tracking_at timestamptz;

COMMENT ON COLUMN public.brands.daily_tracking_at IS
  'When the hourly scheduler last started the brand''s daily run in its own time zone; null before the first. Set by the server only (00627).';

-- ── 3. Guard: daily_tracking_at is server-side only ───────────────────────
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
                            OR NEW.staff_stopped_at IS NOT NULL
                            OR NEW.daily_tracking_at IS NOT NULL))
     OR (TG_OP = 'UPDATE' AND (NEW.sentiment_enabled IS DISTINCT FROM OLD.sentiment_enabled
                               OR NEW.staff_stopped_at IS DISTINCT FROM OLD.staff_stopped_at
                               OR NEW.daily_tracking_at IS DISTINCT FROM OLD.daily_tracking_at))
  THEN
    RAISE EXCEPTION 'brand column is managed server-side and cannot be set from the client'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;
