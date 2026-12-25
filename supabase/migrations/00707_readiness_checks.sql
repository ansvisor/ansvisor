-- ============================================================================
-- 00707: the free agent readiness page's checks (#3833)
-- ============================================================================
-- /tools/agent-readiness reads a site a visitor names, with no account. This
-- keeps a day of answers and holds the page's limits in one place, so they
-- are the same whichever API instance answers:
--
--   * readiness_checks: one row per domain, kept 24 hours. A second visitor
--     gets the answer already there; the site isn't read again, whether it
--     could be read or not. `reads` counts the reads begun for it, which the
--     day's total adds up. A row still 'reading' past its lease belonged to
--     an instance that stopped, and may be taken again.
--   * readiness_visitors: a line per check asked for, for the hourly limit,
--     removed after an hour. `visitor` is a code the API makes from the
--     address with a secret key; the address itself is never here.
--
-- readiness_claim() decides, one caller at a time (an advisory lock held for
-- a few small reads), so two requests at once can't both take the last place.
--
-- Server-only: RLS on with no policies, and nothing granted to the browser's
-- roles. Schema and functions only.

create table if not exists public.readiness_checks (
  domain text primary key check (
    char_length(domain) between 3 and 253 and domain = lower(domain)
  ),
  status text not null default 'reading' check (status in ('reading', 'done', 'failed')),
  -- The read in progress: only its holder may store the answer.
  claim uuid not null default gen_random_uuid(),
  lease_until timestamptz not null,
  reads integer not null default 1 check (reads > 0),
  result jsonb check (result is null or jsonb_typeof(result) = 'object'),
  created_at timestamptz not null default now(),
  check ((status = 'reading') = (result is null))
);

create index if not exists readiness_checks_created_idx
  on public.readiness_checks (created_at);

create table if not exists public.readiness_visitors (
  id bigint generated always as identity primary key,
  visitor text not null check (char_length(visitor) between 16 and 64),
  asked_at timestamptz not null default now()
);

create index if not exists readiness_visitors_visitor_idx
  on public.readiness_visitors (visitor, asked_at);
create index if not exists readiness_visitors_asked_idx
  on public.readiness_visitors (asked_at);

alter table public.readiness_checks enable row level security;
alter table public.readiness_visitors enable row level security;
revoke all on public.readiness_checks from anon, authenticated;
revoke all on public.readiness_visitors from anon, authenticated;

comment on table public.readiness_checks is
  'The free agent readiness page''s answers (00707, #3833): one per domain, kept 24 hours. Server-only.';
comment on table public.readiness_visitors is
  'The free agent readiness page''s hourly limit (00707, #3833): a keyed code per check, never an address, kept one hour. Server-only.';

-- Removes what is past its time; the API also runs it every hour.
create or replace function public.readiness_purge()
returns void
language sql
security definer
set search_path to ''
as $$
  delete from public.readiness_checks where created_at <= now() - interval '24 hours';
  delete from public.readiness_visitors where asked_at <= now() - interval '1 hour';
$$;

-- What a visitor's check of a domain is answered with:
--   {"code": "claimed", "claim": uuid}        read it, then store the answer
--   {"code": "ready", "status", "result"}     the day's answer
--   {"code": "reading"}                       another visitor's read is on
--   {"code": "visitor_limit", "retry_after"}  seconds until one is free
--   {"code": "daily_limit"} / {"code": "busy"}
create or replace function public.readiness_claim(
  p_domain text,
  p_visitor text,
  p_hourly integer,
  p_daily integer,
  p_at_once integer,
  p_lease_seconds integer
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_now timestamptz;
  v_asked integer;
  v_oldest timestamptz;
  v_row public.readiness_checks%rowtype;
  v_claim uuid := gen_random_uuid();
begin
  perform pg_advisory_xact_lock(hashtextextended('readiness_claim', 0));
  -- The time once the lock is held, not when the call began to wait for it.
  v_now := clock_timestamp();

  delete from public.readiness_checks where created_at <= v_now - interval '24 hours';
  delete from public.readiness_visitors where asked_at <= v_now - interval '1 hour';

  -- Every check asked for counts, one answered from the day's rows too.
  select count(*), min(asked_at) into v_asked, v_oldest
  from public.readiness_visitors where visitor = p_visitor;
  if v_asked >= p_hourly then
    return jsonb_build_object(
      'code', 'visitor_limit',
      'retry_after',
      greatest(1, ceil(extract(epoch from (v_oldest + interval '1 hour' - v_now))))::integer
    );
  end if;

  select * into v_row from public.readiness_checks where domain = p_domain;
  if v_row.domain is not null and v_row.status <> 'reading' then
    insert into public.readiness_visitors (visitor, asked_at) values (p_visitor, v_now);
    return jsonb_build_object('code', 'ready', 'status', v_row.status, 'result', v_row.result);
  end if;
  if v_row.domain is not null and v_row.lease_until > v_now then
    insert into public.readiness_visitors (visitor, asked_at) values (p_visitor, v_now);
    return jsonb_build_object('code', 'reading');
  end if;

  if (select coalesce(sum(reads), 0) from public.readiness_checks) >= p_daily then
    return jsonb_build_object('code', 'daily_limit');
  end if;
  if (
    select count(*) from public.readiness_checks
    where status = 'reading' and lease_until > v_now
  ) >= p_at_once then
    return jsonb_build_object('code', 'busy');
  end if;

  insert into public.readiness_visitors (visitor, asked_at) values (p_visitor, v_now);
  insert into public.readiness_checks as c (domain, claim, lease_until, created_at)
  values (p_domain, v_claim, v_now + make_interval(secs => p_lease_seconds), v_now)
  on conflict (domain) do update
    set claim = excluded.claim, lease_until = excluded.lease_until, reads = c.reads + 1;
  return jsonb_build_object('code', 'claimed', 'claim', v_claim);
end;
$$;

revoke all on function public.readiness_purge() from public, anon, authenticated;
revoke all on function public.readiness_claim(text, text, integer, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.readiness_purge() to service_role;
grant execute on function public.readiness_claim(text, text, integer, integer, integer, integer)
  to service_role;
