-- ============================================================================
-- 00712: two sites' agent readiness side by side (#3848)
-- ============================================================================
-- /tools/compare-agent-readiness puts two sites' checks (00707) next to each
-- other. The reads, the day of answers and the limits stay 00707's; this adds
--
--   * readiness_comparisons: what a comparison showed, so its link opens the
--     same thing without reading either site again. Kept 30 days. The id is
--     random, and nothing says who asked. The same two answers asked for
--     again get the same row.
--   * readiness_hidden_sites: sites whose owner asked us not to show their
--     result. A comparison with one of them, or with a subdomain of one, is
--     neither made nor opened. To add one:
--       select public.readiness_hide_site('northbound.example');
--
-- readiness_compare_claim() decides for both sites at once: at a limit neither
-- is read, and none of the visitor's checks is used up. An answer already kept
-- costs nothing.
--
-- Server-only: RLS on with no policies, and nothing granted to the browser's
-- roles. Schema and functions only.

create table if not exists public.readiness_comparisons (
  id uuid primary key default gen_random_uuid(),
  site text not null check (char_length(site) between 3 and 253 and site = lower(site)),
  rival text not null check (char_length(rival) between 3 and 253 and rival = lower(rival)),
  -- The two reads it shows (readiness_checks.claim).
  site_claim uuid not null,
  rival_claim uuid not null,
  -- {"site": side, "rival": side}, as the page shows them.
  result jsonb not null check (jsonb_typeof(result) = 'object'),
  created_at timestamptz not null default now(),
  check (site <> rival),
  unique (site_claim, rival_claim)
);

create index if not exists readiness_comparisons_created_idx
  on public.readiness_comparisons (created_at);

create table if not exists public.readiness_hidden_sites (
  domain text primary key check (
    char_length(domain) between 3 and 253 and domain = lower(domain) and domain not like 'www.%'
  ),
  created_at timestamptz not null default now()
);

alter table public.readiness_comparisons enable row level security;
alter table public.readiness_hidden_sites enable row level security;
revoke all on public.readiness_comparisons from anon, authenticated;
revoke all on public.readiness_hidden_sites from anon, authenticated;

comment on table public.readiness_comparisons is
  'What a comparison of two sites'' agent readiness showed (00712, #3848), for its link: kept 30 days, nothing about the visitor. Server-only.';
comment on table public.readiness_hidden_sites is
  'Sites left out of agent readiness comparisons at their owner''s request (00712, #3848); add with readiness_hide_site(). Server-only.';

-- Whether a site, or one it is a subdomain of, is on the list.
create or replace function public.readiness_is_hidden(p_domain text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1 from public.readiness_hidden_sites h
    where h.domain = p_domain
       or right(p_domain, char_length(h.domain) + 1) = '.' || h.domain
  );
$$;

-- Puts a site on the list and deletes the comparisons that show it.
create or replace function public.readiness_hide_site(p_domain text)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_deleted integer;
begin
  insert into public.readiness_hidden_sites (domain)
  values (regexp_replace(lower(trim(p_domain)), '^www\.', ''))
  on conflict (domain) do nothing;
  delete from public.readiness_comparisons
  where public.readiness_is_hidden(site) or public.readiness_is_hidden(rival);
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

-- What a visitor's comparison of two sites is answered with:
--   {"code": "claims", "claims": [a, b]}  in the sites' order, each one of
--       {"code": "ready", "claim", "status", "result", "checked_at"}
--       {"code": "claimed", "claim"}      read it, then store the answer
--       {"code": "reading"}               another visitor's read is on
--   {"code": "hidden", "site": n}         which one (0 or 1) is on the list
--   {"code": "visitor_limit", "retry_after"} / "daily_limit" / "busy"
create or replace function public.readiness_compare_claim(
  p_sites text[],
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
  v_row public.readiness_checks%rowtype;
  v_one jsonb;
  v_claims jsonb := '[]'::jsonb;
begin
  if coalesce(array_length(p_sites, 1), 0) <> 2 or p_sites[1] = p_sites[2] then
    raise exception 'readiness_compare_claim: two different sites are needed';
  end if;
  for i in 1..2 loop
    if public.readiness_is_hidden(p_sites[i]) then
      return jsonb_build_object('code', 'hidden', 'site', i - 1);
    end if;
  end loop;

  -- readiness_claim's own lock, taken first and held for both sites.
  perform pg_advisory_xact_lock(hashtextextended('readiness_claim', 0));

  begin
    for i in 1..2 loop
      select * into v_row from public.readiness_checks
      where domain = p_sites[i]
        and status <> 'reading'
        and created_at > clock_timestamp() - interval '24 hours';
      if v_row.domain is not null and (v_row.status = 'failed' or v_row.result ? 'checks') then
        v_claims := v_claims || jsonb_build_object(
          'code', 'ready',
          'claim', v_row.claim,
          'status', v_row.status,
          'result', v_row.result,
          'checked_at', v_row.created_at
        );
        continue;
      end if;
      if v_row.domain is not null then
        -- Kept by the version before this one, without the list of checks:
        -- read again, once, as a read whose time ran out.
        update public.readiness_checks
        set status = 'reading', result = null, lease_until = clock_timestamp()
        where domain = p_sites[i];
      end if;
      v_one := public.readiness_claim(
        p_sites[i], p_visitor, p_hourly, p_daily, p_at_once, p_lease_seconds
      );
      if v_one ->> 'code' not in ('claimed', 'reading') then
        -- A limit: undoes what the first site took.
        raise exception using errcode = 'RDLIM';
      end if;
      v_claims := v_claims || v_one;
    end loop;
  exception when sqlstate 'RDLIM' then
    return v_one;
  end;
  return jsonb_build_object('code', 'claims', 'claims', v_claims);
end;
$$;

-- Keeps what a comparison showed: {"id", "created_at"}, or null when the
-- day's p_daily comparisons are kept already. A site put on the list while it
-- was being read is refused.
create or replace function public.readiness_compare_keep(
  p_site text,
  p_rival text,
  p_site_claim uuid,
  p_rival_claim uuid,
  p_result jsonb,
  p_daily integer
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_row public.readiness_comparisons%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended('readiness_compare_keep', 0));
  if public.readiness_is_hidden(p_site) or public.readiness_is_hidden(p_rival) then
    return null;
  end if;
  select * into v_row from public.readiness_comparisons
  where site_claim = p_site_claim and rival_claim = p_rival_claim;
  if v_row.id is null then
    if (
      select count(*) from public.readiness_comparisons
      where created_at > now() - interval '24 hours'
    ) >= p_daily then
      return null;
    end if;
    insert into public.readiness_comparisons (site, rival, site_claim, rival_claim, result)
    values (p_site, p_rival, p_site_claim, p_rival_claim, p_result)
    returning * into v_row;
  end if;
  return jsonb_build_object('id', v_row.id, 'created_at', v_row.created_at);
end;
$$;

-- A kept comparison by its id; null once its 30 days are over, or when one of
-- its sites is on the list.
create or replace function public.readiness_comparison(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select jsonb_build_object('id', c.id, 'created_at', c.created_at, 'result', c.result)
  from public.readiness_comparisons c
  where c.id = p_id
    and c.created_at > now() - interval '30 days'
    and not public.readiness_is_hidden(c.site)
    and not public.readiness_is_hidden(c.rival);
$$;

-- 00707's hourly sweep, with the comparisons past their 30 days.
create or replace function public.readiness_purge()
returns void
language sql
security definer
set search_path to ''
as $$
  delete from public.readiness_checks where created_at <= now() - interval '24 hours';
  delete from public.readiness_visitors where asked_at <= now() - interval '1 hour';
  delete from public.readiness_comparisons where created_at <= now() - interval '30 days';
$$;

revoke all on function public.readiness_is_hidden(text) from public, anon, authenticated;
revoke all on function public.readiness_hide_site(text) from public, anon, authenticated;
revoke all on function public.readiness_compare_claim(text[], text, integer, integer, integer, integer)
  from public, anon, authenticated;
revoke all on function public.readiness_compare_keep(text, text, uuid, uuid, jsonb, integer)
  from public, anon, authenticated;
revoke all on function public.readiness_comparison(uuid) from public, anon, authenticated;
revoke all on function public.readiness_purge() from public, anon, authenticated;
grant execute on function public.readiness_is_hidden(text) to service_role;
grant execute on function public.readiness_hide_site(text) to service_role;
grant execute on function public.readiness_compare_claim(text[], text, integer, integer, integer, integer)
  to service_role;
grant execute on function public.readiness_compare_keep(text, text, uuid, uuid, jsonb, integer)
  to service_role;
grant execute on function public.readiness_comparison(uuid) to service_role;
grant execute on function public.readiness_purge() to service_role;
