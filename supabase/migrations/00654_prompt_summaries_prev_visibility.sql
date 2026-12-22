-- ============================================================================
-- 00654: the previous period's Visibility parts, kept with the stored 30 days
-- ============================================================================
-- Tracked Prompts' Visibility column shows how each prompt's AI Visibility
-- Score moved against the period before, as Positions already does (owner,
-- 22 Dec 2026). The score comes from three parts over a prompt's answers:
-- those that mention the brand, those that cite it, and the mean of
-- 1/position. A large brand's table reads its default 30 days from
-- prompt_summaries_30d (00630), which kept only the Positions sums of the 30
-- days before. So the same three parts for the 30 days before are kept too:
--
--   * prompt_summaries_30d gets prev_mention_answers, prev_citation_answers,
--     prev_sum_inv_position and prev_inv_position_count, and
--     prev_visibility_stored (whether the row has them). Constant defaults
--     (and a nullable column), so adding them is a catalog change only: no
--     table rewrite and no backfill.
--   * prompt_summaries_compute returns them too. It already reads the answers
--     from p_prev_from, for the Positions trend, so this adds no scan. Its
--     return type changes, so it is dropped and created again.
--   * refresh_prompt_summaries_30d stores them.
--
-- prompt_summaries_30d_read and prompt_summaries_live return every column of
-- their rows (to_jsonb), so they pass the new ones on unchanged.
--
-- Schema and functions only; it fills nothing, so it applies in seconds.
-- Rows stored before it keep prev_visibility_stored false until each brand's
-- next refresh (its next settled run or the nightly sweep): the page shows no
-- change for them until then, never a wrong one.
--
-- Safe to run twice.

set lock_timeout = '5s';

alter table public.prompt_summaries_30d
  add column if not exists prev_mention_answers    integer not null default 0,
  add column if not exists prev_citation_answers   integer not null default 0,
  add column if not exists prev_sum_inv_position   double precision,
  add column if not exists prev_inv_position_count integer not null default 0,
  -- Whether the row's previous parts were stored (rows from before 00654 weren't).
  add column if not exists prev_visibility_stored  boolean not null default false;

drop function if exists public.prompt_summaries_compute(uuid, timestamptz, timestamptz, timestamptz, uuid[]);

-- Per (prompt, platform) over [p_prev_from, p_to]: the window's sums from
-- p_from on, and the Positions and Visibility sums before it (00630, 00654).
create function public.prompt_summaries_compute(
  p_brand_id   uuid,
  p_prev_from  timestamptz,
  p_from       timestamptz,
  p_to         timestamptz,
  p_prompt_ids uuid[] default null
)
returns table (
  prompt_id               uuid,
  platform                text,
  runs                    integer,
  visible_runs            integer,
  mention_answers         integer,
  citation_answers        integer,
  sum_visibility          numeric,
  sum_visibility_visible  numeric,
  total_mentions          bigint,
  total_citations         bigint,
  sum_inv_position        numeric,
  inv_position_count      integer,
  last_run_at             timestamptz,
  position_sum            double precision,
  position_count          integer,
  entity_sum              double precision,
  entity_count            integer,
  prev_runs               integer,
  prev_position_sum       double precision,
  prev_position_count     integer,
  prev_mention_answers    integer,
  prev_citation_answers   integer,
  prev_sum_inv_position   double precision,
  prev_inv_position_count integer,
  prev_visibility_stored  boolean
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
           and pr.mention_count > 0 and pr.mention_position > 0))::integer,
         (count(*) filter (where pr.created_at < p_from and pr.mention_count > 0))::integer,
         (count(*) filter (where pr.created_at < p_from and pr.citation_count > 0))::integer,
         (sum(1.0 / pr.mention_position) filter (where pr.created_at < p_from
           and pr.mention_position is not null))::double precision,
         (count(*) filter (where pr.created_at < p_from
           and pr.mention_position is not null))::integer,
         true
  from public.prompt_results pr
  where pr.brand_id = p_brand_id
    and pr.prompt_id is not null
    and pr.platform <> 'chatgpt-shopping'  -- #155 - isolate from analytics
    and pr.created_at >= p_prev_from
    and pr.created_at <= p_to
    and (p_prompt_ids is null or pr.prompt_id = any (p_prompt_ids))
  group by pr.prompt_id, pr.platform;
$$;

-- As 00630, storing the previous Visibility parts too.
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
    prev_position_sum, prev_position_count, prev_mention_answers,
    prev_citation_answers, prev_sum_inv_position, prev_inv_position_count,
    prev_visibility_stored)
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

comment on function public.prompt_summaries_compute(uuid, timestamptz, timestamptz, timestamptz, uuid[]) is
  'Tracked Prompts'' sums per (prompt, platform) from the answers (00630, 00654): prompt_visibility_summaries'' and prompt_position_summaries_json''s over [p_from, p_to], and the Positions and Visibility-score sums over [p_prev_from, p_from). Security invoker; for refresh_prompt_summaries_30d and prompt_summaries_live.';

revoke execute on function public.prompt_summaries_compute(uuid, timestamptz, timestamptz, timestamptz, uuid[])
  from public, anon, authenticated;

reset lock_timeout;
