-- ============================================================================
-- 00630: Tracked Prompts' 30 days, stored once a day for a large brand
-- ============================================================================
-- The Tracked Prompts table opens on the last 30 days, sorted by Visibility,
-- with a Performance filter: every prompt needs its figures before the first
-- row shows. They come from the answers over the window
-- (prompt_visibility_summaries, prompt_position_summaries_json, 00434) and,
-- for the Positions trend, the 30 days before. A brand tracking 10,000
-- prompts on four engines reads 2.4 million answers for that, past the
-- statement timeout, and the columns read "—". The daily rollups don't help:
-- with one answer a day (00609) they hold a row per answer.
--
-- So a brand with many prompts gets those figures stored, once per day, per
-- prompt and engine:
--   * prompt_summaries_30d: the sums both reads add up, per (prompt,
--     platform), over the 30 days to computed_at and, for the Positions
--     trend, the 30 days before. Every location blended, as the table opens.
--   * prompt_summaries_30d_brands: when each brand's rows were stored, and
--     their window.
--   * prompt_summaries_compute: the sums, from the answers, with the two
--     reads' own filters (chatgpt-shopping left out, every answer counted).
--     For the stored rows, and for a few prompts at a time (below).
--   * refresh_prompt_summaries_30d(brand): rewrites one brand's rows, for a
--     brand with at least p_min_prompts prompts (1,000); a smaller brand's
--     rows are removed and it reads the answers as before. The server calls
--     it after a brand's tracking run settles and in the nightly sweep
--     (server/src/lib/prompt-summaries.js).
--   * prompt_summaries_30d_read(brand): what the page reads, null when the
--     brand has no rows from the last 36 hours, so the page then reads the
--     answers as before.
--   * prompt_summaries_live(brand, prompt ids, window): the same sums for the
--     prompts added since the rows were stored, from their own answers.
--
-- Schema and functions only; it fills nothing, so it applies in seconds. The
-- first settled run or nightly sweep fills each brand.
-- server/src/scripts/refresh-prompt-summaries.js fills them by hand, brand by
-- brand.

set lock_timeout = '5s';

create table if not exists public.prompt_summaries_30d (
  brand_id               uuid not null references public.brands(id) on delete cascade,
  prompt_id              uuid not null,
  platform               text,
  -- The 30 days to computed_at: prompt_visibility_summaries' sums.
  runs                   integer not null,
  visible_runs           integer not null,
  mention_answers        integer not null,
  citation_answers       integer not null,
  sum_visibility         numeric not null,
  sum_visibility_visible numeric not null,
  total_mentions         bigint not null,
  total_citations        bigint not null,
  sum_inv_position       numeric,
  inv_position_count     integer not null,
  last_run_at            timestamptz,
  -- The same 30 days: prompt_position_summaries_json's sums.
  position_sum           double precision not null,
  position_count         integer not null,
  entity_sum             double precision not null,
  entity_count           integer not null,
  -- The 30 days before, for the Positions trend.
  prev_runs              integer not null,
  prev_position_sum      double precision not null,
  prev_position_count    integer not null
);

create index if not exists idx_prompt_summaries_30d_brand
  on public.prompt_summaries_30d (brand_id);

create table if not exists public.prompt_summaries_30d_brands (
  brand_id    uuid primary key references public.brands(id) on delete cascade,
  window_from timestamptz not null,
  window_to   timestamptz not null,
  computed_at timestamptz not null default now()
);

-- Read by the security definer functions and written by the refresh only.
alter table public.prompt_summaries_30d enable row level security;
alter table public.prompt_summaries_30d_brands enable row level security;

comment on table public.prompt_summaries_30d is
  'Tracked Prompts'' 30-day figures per (brand, prompt, platform) for a brand with many prompts (00630): the sums of prompt_visibility_summaries and prompt_position_summaries_json over the 30 days to computed_at, and the Positions sums of the 30 days before. Rewritten by refresh_prompt_summaries_30d.';
comment on table public.prompt_summaries_30d_brands is
  'When each brand''s prompt_summaries_30d rows were stored, and their window (00630).';

-- ── The sums, from the answers ─────────────────────────────────────────────

-- Per (prompt, platform) over [p_prev_from, p_to]: the window's sums from
-- p_from on, and the Positions sums before it. Every filter as the two reads
-- (00434): the brand's answers with a prompt, chatgpt-shopping left out,
-- every answer counted, every location blended. With p_prompt_ids, those
-- prompts only. Security invoker; the functions below call it.
create or replace function public.prompt_summaries_compute(
  p_brand_id   uuid,
  p_prev_from  timestamptz,
  p_from       timestamptz,
  p_to         timestamptz,
  p_prompt_ids uuid[] default null
)
returns table (
  prompt_id              uuid,
  platform               text,
  runs                   integer,
  visible_runs           integer,
  mention_answers        integer,
  citation_answers       integer,
  sum_visibility         numeric,
  sum_visibility_visible numeric,
  total_mentions         bigint,
  total_citations        bigint,
  sum_inv_position       numeric,
  inv_position_count     integer,
  last_run_at            timestamptz,
  position_sum           double precision,
  position_count         integer,
  entity_sum             double precision,
  entity_count           integer,
  prev_runs              integer,
  prev_position_sum      double precision,
  prev_position_count    integer
)
language sql
stable
set search_path to 'public'
set plan_cache_mode to 'force_custom_plan'
as $$
  select pr.prompt_id,
         pr.platform,
         (count(*) filter (where pr.created_at >= p_from))::integer,
         (count(*) filter (where pr.created_at >= p_from
           and (pr.mention_count > 0 or pr.citation_count > 0)))::integer,
         (count(*) filter (where pr.created_at >= p_from and pr.mention_count > 0))::integer,
         (count(*) filter (where pr.created_at >= p_from and pr.citation_count > 0))::integer,
         coalesce(sum(coalesce(pr.visibility_score, 0)) filter (where pr.created_at >= p_from), 0),
         coalesce(sum(coalesce(pr.visibility_score, 0)) filter (where pr.created_at >= p_from
           and (pr.mention_count > 0 or pr.citation_count > 0)), 0),
         coalesce(sum(pr.mention_count) filter (where pr.created_at >= p_from), 0)::bigint,
         coalesce(sum(pr.citation_count) filter (where pr.created_at >= p_from), 0)::bigint,
         sum(1.0 / pr.mention_position) filter (where pr.created_at >= p_from
           and pr.mention_position is not null),
         (count(*) filter (where pr.created_at >= p_from
           and pr.mention_position is not null))::integer,
         max(pr.created_at) filter (where pr.created_at >= p_from),
         coalesce(sum(pr.mention_position) filter (where pr.created_at >= p_from
           and pr.mention_count > 0 and pr.mention_position > 0), 0)::double precision,
         (count(*) filter (where pr.created_at >= p_from
           and pr.mention_count > 0 and pr.mention_position > 0))::integer,
         coalesce(sum(pr.mentioned_entity_count) filter (where pr.created_at >= p_from
           and pr.mention_count > 0 and pr.mention_position > 0
           and pr.mentioned_entity_count > 0), 0)::double precision,
         (count(*) filter (where pr.created_at >= p_from
           and pr.mention_count > 0 and pr.mention_position > 0
           and pr.mentioned_entity_count > 0))::integer,
         (count(*) filter (where pr.created_at < p_from))::integer,
         coalesce(sum(pr.mention_position) filter (where pr.created_at < p_from
           and pr.mention_count > 0 and pr.mention_position > 0), 0)::double precision,
         (count(*) filter (where pr.created_at < p_from
           and pr.mention_count > 0 and pr.mention_position > 0))::integer
  from public.prompt_results pr
  where pr.brand_id = p_brand_id
    and pr.prompt_id is not null
    and pr.platform <> 'chatgpt-shopping'  -- #155 - isolate from analytics
    and pr.created_at >= p_prev_from
    and pr.created_at <= p_to
    and (p_prompt_ids is null or pr.prompt_id = any (p_prompt_ids))
  group by pr.prompt_id, pr.platform;
$$;

-- ── The refresh: one brand's rows ──────────────────────────────────────────

-- Rewrites the brand's rows for the 30 days to now and the 30 before, in one
-- transaction, so the page reads all of them or none. A brand with fewer than
-- p_min_prompts prompts has its rows removed: it reads the answers as before,
-- which is quick for it and current to the minute. Resolves to whether rows
-- were stored. One refresh per brand at a time.
create or replace function public.refresh_prompt_summaries_30d(
  p_brand_id    uuid,
  p_min_prompts integer default 1000
)
returns boolean
language plpgsql
set search_path to 'public'
set work_mem to '64MB'
as $$
declare
  v_to   timestamptz := now();
  v_from timestamptz := v_to - interval '30 days';
  v_prompts bigint;
begin
  perform pg_advisory_xact_lock(
    hashtextextended('refresh_prompt_summaries_30d:' || p_brand_id::text, 0));

  select count(*) into v_prompts
  from public.prompts p
  join public.prompt_sets s on s.id = p.prompt_set_id
  where s.brand_id = p_brand_id;

  delete from public.prompt_summaries_30d where brand_id = p_brand_id;

  if v_prompts < p_min_prompts then
    delete from public.prompt_summaries_30d_brands where brand_id = p_brand_id;
    return false;
  end if;

  insert into public.prompt_summaries_30d (
    brand_id, prompt_id, platform, runs, visible_runs, mention_answers,
    citation_answers, sum_visibility, sum_visibility_visible, total_mentions,
    total_citations, sum_inv_position, inv_position_count, last_run_at,
    position_sum, position_count, entity_sum, entity_count, prev_runs,
    prev_position_sum, prev_position_count)
  select p_brand_id, c.*
  from public.prompt_summaries_compute(
    p_brand_id, v_from - interval '30 days', v_from, v_to) c;

  insert into public.prompt_summaries_30d_brands (brand_id, window_from, window_to, computed_at)
  values (p_brand_id, v_from, v_to, clock_timestamp())
  on conflict (brand_id) do update set
    window_from = excluded.window_from,
    window_to   = excluded.window_to,
    computed_at = excluded.computed_at;

  return true;
end;
$$;

-- ── The reads ──────────────────────────────────────────────────────────────

-- The rows as one jsonb value (PostgREST's max_rows would cut a large
-- brand's), with their window: { computed_at, window_from, window_to, rows }.
-- Null when the brand has no rows stored in the last 36 hours, or the caller
-- may not read it: the page then reads the answers.
create or replace function public.prompt_summaries_30d_read(p_brand_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_brand public.prompt_summaries_30d_brands%rowtype;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  select * into v_brand
  from public.prompt_summaries_30d_brands b
  where b.brand_id = p_brand_id
    and b.computed_at > now() - interval '36 hours';
  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'computed_at', v_brand.computed_at,
    'window_from', v_brand.window_from,
    'window_to',   v_brand.window_to,
    'rows', coalesce((
      select jsonb_agg(to_jsonb(s) - 'brand_id')
      from public.prompt_summaries_30d s
      where s.brand_id = p_brand_id
    ), '[]'::jsonb));
end;
$$;

-- The same sums for a few prompts (those added since the rows were stored),
-- over the window given, from their own answers. Null when the caller may not
-- read the brand. At most 500 prompts a call.
create or replace function public.prompt_summaries_live(
  p_brand_id   uuid,
  p_prompt_ids uuid[],
  p_prev_from  timestamptz,
  p_from       timestamptz,
  p_to         timestamptz
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set plan_cache_mode to 'force_custom_plan'
as $$
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;
  if coalesce(cardinality(p_prompt_ids), 0) = 0 then
    return '[]'::jsonb;
  end if;
  if cardinality(p_prompt_ids) > 500 then
    raise exception 'prompt_summaries_live: at most 500 prompts a call';
  end if;

  return coalesce((
    select jsonb_agg(to_jsonb(c))
    from public.prompt_summaries_compute(
      p_brand_id, p_prev_from, p_from, p_to, p_prompt_ids) c
  ), '[]'::jsonb);
end;
$$;

comment on function public.prompt_summaries_compute(uuid, timestamptz, timestamptz, timestamptz, uuid[]) is
  'Tracked Prompts'' sums per (prompt, platform) from the answers (00630): prompt_visibility_summaries'' and prompt_position_summaries_json''s over [p_from, p_to], and the Positions sums over [p_prev_from, p_from). Security invoker; for refresh_prompt_summaries_30d and prompt_summaries_live.';
comment on function public.refresh_prompt_summaries_30d(uuid, integer) is
  'Rewrites one brand''s prompt_summaries_30d rows for the 30 days to now (00630), or removes them for a brand with fewer than p_min_prompts prompts. Service role only: after a settled run and in the nightly sweep (server/src/lib/prompt-summaries.js).';
comment on function public.prompt_summaries_30d_read(uuid) is
  'Tracked Prompts'' stored 30-day figures for a brand (00630), as one jsonb value; null without rows from the last 36 hours. Security definer, for a person who can access the brand (can_access_brand) and the service role; anyone else reads null.';
comment on function public.prompt_summaries_live(uuid, uuid[], timestamptz, timestamptz, timestamptz) is
  'Tracked Prompts'' sums for up to 500 of a brand''s prompts from their answers (00630): the prompts added since its stored rows. Security definer, for a person who can access the brand (can_access_brand) and the service role; anyone else reads null.';

revoke execute on function public.prompt_summaries_compute(uuid, timestamptz, timestamptz, timestamptz, uuid[])
  from public, anon, authenticated;
revoke execute on function public.refresh_prompt_summaries_30d(uuid, integer)
  from public, anon, authenticated;
revoke execute on function public.prompt_summaries_30d_read(uuid) from public, anon;
grant execute on function public.prompt_summaries_30d_read(uuid) to authenticated, service_role;
revoke execute on function public.prompt_summaries_live(uuid, uuid[], timestamptz, timestamptz, timestamptz)
  from public, anon;
grant execute on function public.prompt_summaries_live(uuid, uuid[], timestamptz, timestamptz, timestamptz)
  to authenticated, service_role;

reset lock_timeout;
