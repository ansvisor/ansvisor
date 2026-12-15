-- ============================================================================
-- 00632: tracking health, for Ansvisor staff
-- ============================================================================
-- Scale plan PR 13. When the scraping provider runs out of credits, every
-- brand on it stops getting answers, and until now a refused task was only
-- logged. The server now counts what the provider used and refused, and staff
-- get an e-mail and a page (/dashboard/admin/tracking-health) before a
-- customer notices (server/src/lib/health/tracking-health.js).
--
-- 1. `tracking_provider_days`: per UTC day and provider, the credits its
--    finished tasks reported, and the tasks it refused: for credits (HTTP
--    402), for its rate limit (429), with a server error (5xx), or otherwise.
--    The last balance a credit refusal reported is kept with the day.
--
-- 2. `tracking_provider_note(...)`: adds a batch of those counts to a day.
--    The server sums them in memory and writes about once a minute.
--
-- 3. `tracking_alert_settings`: one row. The balance staff enter after a
--    top-up (the provider has no balance API), the days of credit left that
--    warn, and the database disk's size.
--
-- 4. `tracking_alert_sends`: when each kind of staff alert last went out, so
--    one lasting problem is e-mailed at most once an hour.
--
-- 5. `tracking_db_size_days`: the database's and the two answer tables'
--    size, once a day, for the week's growth.
--
-- 6. `tracking_db_sizes()` and `tracking_pending_by_brand()`: reads for the
--    page and the alerts.
--
-- All of it is for the server's service role only: RLS on with no policies,
-- and nothing granted to anon or authenticated.
--
-- Schema and functions only (CLAUDE.md rule 2): every table starts empty.

-- ── 1. tracking_provider_days ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.tracking_provider_days (
  day date NOT NULL,
  provider text NOT NULL CHECK (char_length(provider) BETWEEN 1 AND 32),
  credits_used numeric NOT NULL DEFAULT 0 CHECK (credits_used >= 0),
  refused_credits integer NOT NULL DEFAULT 0 CHECK (refused_credits >= 0),
  refused_rate_limit integer NOT NULL DEFAULT 0 CHECK (refused_rate_limit >= 0),
  refused_server integer NOT NULL DEFAULT 0 CHECK (refused_server >= 0),
  refused_other integer NOT NULL DEFAULT 0 CHECK (refused_other >= 0),
  first_credit_refusal_at timestamptz,
  last_credit_refusal_at timestamptz,
  last_reported_balance numeric,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (day, provider)
);

COMMENT ON TABLE public.tracking_provider_days IS
  'Per UTC day and scraping provider: credits its tasks reported and tasks it refused (00632). Written by the server only.';

ALTER TABLE public.tracking_provider_days ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tracking_provider_days FROM anon, authenticated;
GRANT ALL ON TABLE public.tracking_provider_days TO service_role;

-- ── 2. Add a batch of counts to a day ─────────────────────────────────────
CREATE OR REPLACE FUNCTION public.tracking_provider_note(
  p_day date,
  p_provider text,
  p_credits numeric,
  p_refused_credits integer,
  p_refused_rate_limit integer,
  p_refused_server integer,
  p_refused_other integer,
  p_first_credit_refusal_at timestamptz,
  p_last_credit_refusal_at timestamptz,
  p_balance numeric
)
RETURNS void
LANGUAGE sql
SET search_path = public
AS $$
  INSERT INTO public.tracking_provider_days AS d (
    day, provider, credits_used, refused_credits, refused_rate_limit,
    refused_server, refused_other, first_credit_refusal_at,
    last_credit_refusal_at, last_reported_balance, updated_at
  )
  VALUES (
    p_day, p_provider, greatest(coalesce(p_credits, 0), 0),
    greatest(coalesce(p_refused_credits, 0), 0),
    greatest(coalesce(p_refused_rate_limit, 0), 0),
    greatest(coalesce(p_refused_server, 0), 0),
    greatest(coalesce(p_refused_other, 0), 0),
    p_first_credit_refusal_at, p_last_credit_refusal_at, p_balance, now()
  )
  ON CONFLICT (day, provider) DO UPDATE SET
    credits_used = d.credits_used + EXCLUDED.credits_used,
    refused_credits = d.refused_credits + EXCLUDED.refused_credits,
    refused_rate_limit = d.refused_rate_limit + EXCLUDED.refused_rate_limit,
    refused_server = d.refused_server + EXCLUDED.refused_server,
    refused_other = d.refused_other + EXCLUDED.refused_other,
    first_credit_refusal_at = least(d.first_credit_refusal_at, EXCLUDED.first_credit_refusal_at),
    last_credit_refusal_at = greatest(d.last_credit_refusal_at, EXCLUDED.last_credit_refusal_at),
    last_reported_balance = coalesce(EXCLUDED.last_reported_balance, d.last_reported_balance),
    updated_at = now();
$$;

REVOKE ALL ON FUNCTION public.tracking_provider_note(
  date, text, numeric, integer, integer, integer, integer, timestamptz, timestamptz, numeric
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tracking_provider_note(
  date, text, numeric, integer, integer, integer, integer, timestamptz, timestamptz, numeric
) TO service_role;

-- ── 3. tracking_alert_settings ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.tracking_alert_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  balance_after_top_up numeric CHECK (balance_after_top_up IS NULL OR balance_after_top_up >= 0),
  topped_up_at timestamptz,
  warn_days integer NOT NULL DEFAULT 3 CHECK (warn_days BETWEEN 1 AND 60),
  disk_limit_gb integer NOT NULL DEFAULT 200 CHECK (disk_limit_gb BETWEEN 1 AND 100000),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.tracking_alert_settings IS
  'One row: the scraping provider balance staff entered after a top-up, the days of credit left that warn, and the database disk size (00632).';

ALTER TABLE public.tracking_alert_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tracking_alert_settings FROM anon, authenticated;
GRANT ALL ON TABLE public.tracking_alert_settings TO service_role;

-- ── 4. tracking_alert_sends ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.tracking_alert_sends (
  kind text PRIMARY KEY CHECK (kind IN ('credits', 'low_credits', 'late_run', 'backlog', 'disk')),
  last_sent_at timestamptz NOT NULL
);

COMMENT ON TABLE public.tracking_alert_sends IS
  'When each kind of tracking alert last e-mailed staff, so a lasting problem is sent at most once an hour (00632).';

ALTER TABLE public.tracking_alert_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tracking_alert_sends FROM anon, authenticated;
GRANT ALL ON TABLE public.tracking_alert_sends TO service_role;

-- ── 5. tracking_db_size_days ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.tracking_db_size_days (
  day date PRIMARY KEY,
  database_bytes bigint NOT NULL,
  results_bytes bigint NOT NULL,
  citations_bytes bigint NOT NULL
);

COMMENT ON TABLE public.tracking_db_size_days IS
  'The database and answer tables'' size, once a day, for the staff page''s weekly growth (00632).';

ALTER TABLE public.tracking_db_size_days ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tracking_db_size_days FROM anon, authenticated;
GRANT ALL ON TABLE public.tracking_db_size_days TO service_role;

-- ── 6. Reads ──────────────────────────────────────────────────────────────
-- Sizes from the catalog: no table scan. Rows are the planner's estimate.
CREATE OR REPLACE FUNCTION public.tracking_db_sizes()
RETURNS TABLE (
  database_bytes bigint,
  results_bytes bigint,
  results_rows bigint,
  citations_bytes bigint,
  citations_rows bigint
)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT
    pg_database_size(current_database()),
    pg_total_relation_size('public.prompt_results'::regclass),
    greatest((SELECT reltuples FROM pg_class WHERE oid = 'public.prompt_results'::regclass), 0)::bigint,
    pg_total_relation_size('public.prompt_result_citations'::regclass),
    greatest((SELECT reltuples FROM pg_class WHERE oid = 'public.prompt_result_citations'::regclass), 0)::bigint;
$$;

REVOKE ALL ON FUNCTION public.tracking_db_sizes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tracking_db_sizes() TO service_role;

-- Tasks sent to the provider and not answered yet, per brand, and how many
-- of them for over an hour.
CREATE OR REPLACE FUNCTION public.tracking_pending_by_brand()
RETURNS TABLE (brand_id uuid, pending bigint, over_an_hour bigint)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT
    t.brand_id,
    count(*),
    count(*) FILTER (WHERE t.submitted_at < now() - interval '1 hour')
  FROM public.cloro_pending_tasks t
  GROUP BY t.brand_id;
$$;

REVOKE ALL ON FUNCTION public.tracking_pending_by_brand() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tracking_pending_by_brand() TO service_role;
