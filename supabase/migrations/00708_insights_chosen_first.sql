-- ============================================================================
-- 00708: "Chosen first", who AI names first on buying questions (#3835)
-- ============================================================================
-- Of all answers to the brand's Choose (BOFU) prompts, the share that names a
-- brand before any other tracked one, for the brand and each live competitor,
-- per platform, with the prompts where a rival is first more often. Named
-- first (00587) divides by the answers that already name the brand; this
-- divides by every answer. Counted from the prompt-grain rollups:
--
--   * the brand's firsts: insights_prompt_daily.first_place_answers (00587);
--   * a competitor's: insights_competitor_prompt_daily.first_place_answers,
--     new here and filled by refresh_insights_daily (00688's, that one count
--     added). It is NULL on days not rewritten since; there the count follows
--     from what the row already holds. sum_inv_position adds up 1/position,
--     so with one answer placed it is a first when the sum is 1, and with two
--     the sum is 2 for two firsts, between 1 and 2 for one, and at most 1 for
--     none. Only a prompt asked three or four times a day leaves it open, and
--     only those cells are counted from the answers themselves. So past dates
--     work at once and nothing is backfilled.
--
-- The newest days of the rollups are often past the tables' statistics, so
-- the planner expects about one row in them (see 00705). Nested loops are off
-- inside the read: each rollup range is read once and joined by hash,
-- whatever the statistics say.
--
-- Schema and functions only, applied in seconds (CLAUDE.md rule 2): one
-- nullable column (no table rewrite) and two functions.

set lock_timeout = '5s';

alter table public.insights_competitor_prompt_daily
  add column if not exists first_place_answers integer;

comment on column public.insights_competitor_prompt_daily.first_place_answers is
  'Answers naming the competitor before every other tracked brand (mention_position = 1) (00708). NULL until refresh_insights_daily rewrites the day.';

-- ─── Refresh: 00688 plus the new column ─────────────────────────────────────

create or replace function public.refresh_insights_daily(
  p_brand_id uuid,
  p_day_from date,
  p_day_to date
) returns void
language plpgsql
set search_path to 'public'
as $$
declare
  -- The range's bounds as instants, so the answers are found through
  -- (brand_id, created_at) rather than by reading all of the brand's.
  v_from timestamptz := p_day_from::timestamp at time zone 'utc';
  v_to   timestamptz := (p_day_to + 1)::timestamp at time zone 'utc';
  -- 00609: a day's earlier answers to a prompt on the same engine, model and
  -- location, which a later one replaced; none are counted.
  v_superseded uuid[];
begin
  -- One refresh per brand at a time; the lock releases at commit.
  perform pg_advisory_xact_lock(
    hashtextextended('refresh_insights_daily:' || p_brand_id::text, 0));

  v_superseded := public.prompt_results_superseded(p_brand_id, p_day_from, p_day_to);

  -- 00660: a weekly prompt's latest answer (weekly_carry_days old at most)
  -- counts on each day of the range it wasn't asked, per engine, model and
  -- location, so its days carry no gap and no false drop. Kept apart for
  -- this transaction only; carried_answers says how many a row holds.
  drop table if exists pg_temp.insights_carried_answers;
  create temp table insights_carried_answers on commit drop as
    select c.day, c.result_id
    from public.weekly_carried_answers(p_brand_id, p_day_from, p_day_to) c;

  delete from public.insights_brand_daily
    where brand_id = p_brand_id and day between p_day_from and p_day_to;
  delete from public.insights_competitor_daily
    where brand_id = p_brand_id and day between p_day_from and p_day_to;
  delete from public.insights_prompt_daily
    where brand_id = p_brand_id and day between p_day_from and p_day_to;
  delete from public.insights_competitor_prompt_daily
    where brand_id = p_brand_id and day between p_day_from and p_day_to;

  insert into public.insights_brand_daily (
    brand_id, day, model_used, platform, region,
    answer_count, mention_answers, citation_answers, mentioning_answers,
    sum_visibility, sum_visibility_visible, total_mentions, total_citations,
    positive_count, sum_inv_position, position_count, max_created_at,
    negative_count, sum_position, first_place_answers, citation_links, carried_answers)
  select
    p_brand_id,
    pr.day,
    pr.model_used, pr.platform, pr.region,
    count(*),
    count(*) filter (where pr.mention_count > 0),
    count(*) filter (where pr.citation_count > 0),
    count(*) filter (where pr.mention_count > 0 or pr.citation_count > 0),
    coalesce(sum(pr.visibility_score), 0),
    coalesce(sum(pr.visibility_score)
      filter (where pr.mention_count > 0 or pr.citation_count > 0), 0),
    coalesce(sum(pr.mention_count), 0),
    coalesce(sum(pr.citation_count), 0),
    count(*) filter (where pr.sentiment = 'positive'),
    sum(1.0 / pr.mention_position) filter (where pr.mention_position > 0),
    count(*) filter (where pr.mention_position > 0),
    max(pr.created_at),
    count(*) filter (where pr.sentiment = 'negative'),
    sum(pr.mention_position) filter (where pr.mention_position > 0),
    count(*) filter (where pr.mention_position = 1),
    -- 00587: every link the answer cites, never fewer than ours.
    coalesce(sum(greatest(coalesce(jsonb_array_length(case when jsonb_typeof(pr.citations) = 'array' then pr.citations end), 0), coalesce(pr.citation_count, 0))), 0),
    count(*) filter (where pr.carried)
  from (
    -- The day's own answers, and a weekly prompt's latest one carried
    -- onto a day it wasn't asked (00660).
    select (pr.created_at at time zone 'utc')::date as day, false as carried,
           pr.id, pr.prompt_id, pr.model_used, pr.platform, pr.region, pr.mention_count, pr.citation_count, pr.visibility_score, pr.sentiment, pr.mention_position, pr.citations, pr.competitor_mentions, pr.created_at
    from public.prompt_results pr
    where pr.brand_id = p_brand_id
      and pr.platform <> 'chatgpt-shopping'  -- #155 — isolate from Insights
      and pr.created_at >= v_from
      and pr.created_at < v_to
      and pr.id <> all (v_superseded)
    union all
    select c.day, true, pr.id, pr.prompt_id, pr.model_used, pr.platform, pr.region, pr.mention_count, pr.citation_count, pr.visibility_score, pr.sentiment, pr.mention_position, pr.citations, pr.competitor_mentions, pr.created_at
    from pg_temp.insights_carried_answers c
    join public.prompt_results pr on pr.id = c.result_id
  ) pr
  where true
  group by 2, pr.model_used, pr.platform, pr.region;

  insert into public.insights_prompt_daily (
    brand_id, day, prompt_id, model_used, platform, region,
    answer_count, has_mention, has_citation,
    mention_answers, citation_answers, mentioning_answers, positive_count,
    total_mentions, total_citations, sum_inv_position, position_count,
    negative_count, sum_position, first_place_answers, citation_links,
    sum_visibility, sum_visibility_visible, max_created_at, carried_answers)
  select
    p_brand_id,
    pr.day,
    pr.prompt_id, pr.model_used, pr.platform, pr.region,
    count(*),
    bool_or(pr.mention_count > 0),
    bool_or(pr.citation_count > 0),
    count(*) filter (where pr.mention_count > 0),
    count(*) filter (where pr.citation_count > 0),
    count(*) filter (where pr.mention_count > 0 or pr.citation_count > 0),
    count(*) filter (where pr.sentiment = 'positive'),
    coalesce(sum(pr.mention_count), 0),
    coalesce(sum(pr.citation_count), 0),
    sum(1.0 / pr.mention_position) filter (where pr.mention_position > 0),
    count(*) filter (where pr.mention_position > 0),
    count(*) filter (where pr.sentiment = 'negative'),
    sum(pr.mention_position) filter (where pr.mention_position > 0),
    count(*) filter (where pr.mention_position = 1),
    -- 00587: every link the answer cites, never fewer than ours.
    coalesce(sum(greatest(coalesce(jsonb_array_length(case when jsonb_typeof(pr.citations) = 'array' then pr.citations end), 0), coalesce(pr.citation_count, 0))), 0),
    coalesce(sum(pr.visibility_score), 0),
    coalesce(sum(pr.visibility_score)
      filter (where pr.mention_count > 0 or pr.citation_count > 0), 0),
    max(pr.created_at),
    count(*) filter (where pr.carried)
  from (
    -- The day's own answers, and a weekly prompt's latest one carried
    -- onto a day it wasn't asked (00660).
    select (pr.created_at at time zone 'utc')::date as day, false as carried,
           pr.id, pr.prompt_id, pr.model_used, pr.platform, pr.region, pr.mention_count, pr.citation_count, pr.visibility_score, pr.sentiment, pr.mention_position, pr.citations, pr.competitor_mentions, pr.created_at
    from public.prompt_results pr
    where pr.brand_id = p_brand_id
      and pr.platform <> 'chatgpt-shopping'  -- #155 — isolate from Insights
      and pr.created_at >= v_from
      and pr.created_at < v_to
      and pr.id <> all (v_superseded)
    union all
    select c.day, true, pr.id, pr.prompt_id, pr.model_used, pr.platform, pr.region, pr.mention_count, pr.citation_count, pr.visibility_score, pr.sentiment, pr.mention_position, pr.citations, pr.competitor_mentions, pr.created_at
    from pg_temp.insights_carried_answers c
    join public.prompt_results pr on pr.id = c.result_id
  ) pr
  where true
    and pr.prompt_id is not null
  group by 2, pr.prompt_id, pr.model_used, pr.platform, pr.region;

  insert into public.insights_competitor_daily (
    brand_id, day, competitor_id, model_used, platform, region,
    answer_count, sum_visibility, total_mentions, total_citations,
    mention_answers, citation_answers, sum_inv_position, position_count,
    positive_count, neutral_count, negative_count)
  select
    p_brand_id,
    pr.day,
    cm.value->>'competitor_id',
    pr.model_used, pr.platform, pr.region,
    count(*),
    sum((cm.value->>'visibility_score')::numeric),
    coalesce(sum(coalesce((cm.value->>'mention_count')::int, 0)), 0),
    coalesce(sum(coalesce((cm.value->>'citation_count')::int, 0)), 0),
    count(*) filter (where coalesce((cm.value->>'mention_count')::int, 0) > 0),
    count(*) filter (where coalesce((cm.value->>'citation_count')::int, 0) > 0),
    sum(1.0 / (cm.value->>'mention_position')::numeric)
      filter (where (cm.value->>'mention_position')::numeric > 0),
    count(*) filter (where (cm.value->>'mention_position')::numeric > 0),
    -- 00688: how the answers that name it treat it, from the answer's one
    -- sentiment analysis; an entry without a sentiment wasn't analysed.
    count(*) filter (where cm.value->>'sentiment' = 'positive'),
    count(*) filter (where cm.value->>'sentiment' = 'neutral'),
    count(*) filter (where cm.value->>'sentiment' = 'negative')
  from (
    -- The day's own answers, and a weekly prompt's latest one carried
    -- onto a day it wasn't asked (00660).
    select (pr.created_at at time zone 'utc')::date as day, false as carried,
           pr.id, pr.prompt_id, pr.model_used, pr.platform, pr.region, pr.mention_count, pr.citation_count, pr.visibility_score, pr.sentiment, pr.mention_position, pr.citations, pr.competitor_mentions, pr.created_at
    from public.prompt_results pr
    where pr.brand_id = p_brand_id
      and pr.platform <> 'chatgpt-shopping'  -- #155 — isolate from Insights
      and pr.created_at >= v_from
      and pr.created_at < v_to
      and pr.id <> all (v_superseded)
    union all
    select c.day, true, pr.id, pr.prompt_id, pr.model_used, pr.platform, pr.region, pr.mention_count, pr.citation_count, pr.visibility_score, pr.sentiment, pr.mention_position, pr.citations, pr.competitor_mentions, pr.created_at
    from pg_temp.insights_carried_answers c
    join public.prompt_results pr on pr.id = c.result_id
  ) pr,
       lateral jsonb_array_elements(coalesce(pr.competitor_mentions, '[]'::jsonb)) cm
  where true
    and cm.value ? 'competitor_id'
  group by 2, cm.value->>'competitor_id', pr.model_used, pr.platform, pr.region;

  -- Sightings only, as in 00098; the measures follow insights_competitor_daily.
  insert into public.insights_competitor_prompt_daily (
    brand_id, day, competitor_id, prompt_id, model_used, platform, region, mention_count,
    mention_answers, citation_answers, sum_inv_position, position_count,
    sum_visibility, total_citations, positive_count, neutral_count, negative_count,
    first_place_answers)
  select
    p_brand_id,
    pr.day,
    cm.value->>'competitor_id',
    pr.prompt_id, pr.model_used, pr.platform, pr.region,
    sum(coalesce((cm.value->>'mention_count')::int, 0)),
    count(*) filter (where coalesce((cm.value->>'mention_count')::int, 0) > 0),
    count(*) filter (where coalesce((cm.value->>'citation_count')::int, 0) > 0),
    sum(1.0 / (cm.value->>'mention_position')::numeric)
      filter (where (cm.value->>'mention_position')::numeric > 0),
    count(*) filter (where (cm.value->>'mention_position')::numeric > 0),
    sum((cm.value->>'visibility_score')::numeric),
    coalesce(sum(coalesce((cm.value->>'citation_count')::int, 0)), 0),
    count(*) filter (where cm.value->>'sentiment' = 'positive'),
    count(*) filter (where cm.value->>'sentiment' = 'neutral'),
    count(*) filter (where cm.value->>'sentiment' = 'negative'),
    -- 00708: the answers that name it before every other tracked brand.
    count(*) filter (where (cm.value->>'mention_position')::numeric = 1)
  from (
    -- The day's own answers, and a weekly prompt's latest one carried
    -- onto a day it wasn't asked (00660).
    select (pr.created_at at time zone 'utc')::date as day, false as carried,
           pr.id, pr.prompt_id, pr.model_used, pr.platform, pr.region, pr.mention_count, pr.citation_count, pr.visibility_score, pr.sentiment, pr.mention_position, pr.citations, pr.competitor_mentions, pr.created_at
    from public.prompt_results pr
    where pr.brand_id = p_brand_id
      and pr.platform <> 'chatgpt-shopping'  -- #155 — isolate from Insights
      and pr.created_at >= v_from
      and pr.created_at < v_to
      and pr.id <> all (v_superseded)
    union all
    select c.day, true, pr.id, pr.prompt_id, pr.model_used, pr.platform, pr.region, pr.mention_count, pr.citation_count, pr.visibility_score, pr.sentiment, pr.mention_position, pr.citations, pr.competitor_mentions, pr.created_at
    from pg_temp.insights_carried_answers c
    join public.prompt_results pr on pr.id = c.result_id
  ) pr,
       lateral jsonb_array_elements(coalesce(pr.competitor_mentions, '[]'::jsonb)) cm
  where true
    and pr.prompt_id is not null
    and cm.value ? 'competitor_id'
    and (coalesce((cm.value->>'mention_count')::int, 0) > 0
      or coalesce((cm.value->>'citation_count')::int, 0) > 0
      or coalesce((cm.value->>'visibility_score')::numeric, 0) > 0)
  group by 2, cm.value->>'competitor_id', pr.prompt_id, pr.model_used, pr.platform, pr.region;

  -- 00536: the same days at each prompt's grain, every engine and region
  -- summed, for the Topics tab's longer windows (topics_overview_window).
  -- Written for every brand, ready or not (fast_rollups_ready).
  delete from public.topics_prompt_daily
    where brand_id = p_brand_id and day between p_day_from and p_day_to;
  delete from public.topics_competitor_daily
    where brand_id = p_brand_id and day between p_day_from and p_day_to;

  insert into public.topics_prompt_daily (
    brand_id, day, prompt_id, answer_count, mention_answers, citation_answers,
    mentioning_answers, total_mentions, total_citations, sum_inv_position,
    position_count, max_created_at)
  select d.brand_id, d.day, d.prompt_id,
         sum(d.answer_count), sum(d.mention_answers), sum(d.citation_answers),
         sum(d.mentioning_answers), sum(d.total_mentions), sum(d.total_citations),
         sum(d.sum_inv_position), sum(d.position_count), max(d.max_created_at)
  from public.insights_prompt_daily d
  where d.brand_id = p_brand_id and d.day between p_day_from and p_day_to
  group by d.brand_id, d.day, d.prompt_id;

  insert into public.topics_competitor_daily (
    brand_id, day, prompt_id, competitor_id, mention_count)
  select d.brand_id, d.day, d.prompt_id, d.competitor_id, sum(d.mention_count)
  from public.insights_competitor_prompt_daily d
  where d.brand_id = p_brand_id and d.day between p_day_from and p_day_to
  group by d.brand_id, d.day, d.prompt_id, d.competitor_id;

  -- 00595: Lost this week's stored view of the brand now counts from older
  -- rollups: set aside, as 00246 does for Perception's, so the tab reads the
  -- rollups live until the server stores it again. Last, in the same
  -- transaction: a store that started before this (and read the old
  -- rollups) can't write over it, as its computed_at is earlier.
  update public.visibility_lost_snapshots
  set as_of = null, computed_at = clock_timestamp()
  where brand_id = p_brand_id;
end;
$$;

revoke execute on function public.refresh_insights_daily(uuid, date, date)
  from public, anon, authenticated;

-- ─── The read ───────────────────────────────────────────────────────────────

create or replace function public.insights_chosen_first_daily(
  p_brand_id uuid,
  p_intents text[],
  p_day_from date default null,
  p_day_to date default null,
  p_models text[] default null,
  p_region text default null,
  p_topic_id uuid default null,
  p_prompt_limit integer default 100
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
set enable_nestloop to off
set jit to 'off'
as $$
declare
  v_from date := coalesce(p_day_from, '-infinity'::date);
  v_to date := coalesce(p_day_to, 'infinity'::date);
  v_prompts uuid[];
  v_tracked integer;
  v_result jsonb;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  -- The stage's prompts, as the Overview's stage filter picks them (00592).
  select coalesce(array_agg(p.id), '{}'), count(*) filter (where p.is_active)
  into v_prompts, v_tracked
  from public.prompts p
  join public.prompt_sets ps on ps.id = p.prompt_set_id
  join public.prompt_volumes pv on pv.prompt_id = p.id
  where ps.brand_id = p_brand_id
    and pv.intent = any (p_intents)
    and (p_topic_id is null or p.topic_id = p_topic_id);

  with brand_rows as materialized (
    select d.prompt_id, d.day, d.model_used, d.platform, d.region,
           d.answer_count as answers, d.first_place_answers as firsts
    from public.insights_prompt_daily d
    where d.brand_id = p_brand_id
      and d.prompt_id = any (v_prompts)
      and d.day >= v_from
      and d.day <= v_to
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
  ),
  -- Live competitors only, like the leaderboard. A first adds 1 to the sum
  -- of 1/position, so a row under 1 holds none.
  sightings as materialized (
    select c.id as competitor_id, d.prompt_id, d.day, d.model_used, d.platform, d.region,
           d.first_place_answers, d.position_count, d.sum_inv_position
    from public.insights_competitor_prompt_daily d
    join public.competitors c on c.id::text = d.competitor_id and c.brand_id = p_brand_id
    where d.brand_id = p_brand_id
      and d.prompt_id = any (v_prompts)
      and d.day >= v_from
      and d.day <= v_to
      and (p_models is null or d.model_used = any (p_models))
      and (p_region is null or d.region = p_region)
      and d.sum_inv_position >= 1
      and d.first_place_answers is distinct from 0
  ),
  -- The rows the sum leaves open: three or more answers placed that day, on
  -- a day not rewritten since 00708. Their answers are read once, together.
  open_rows as materialized (
    select prompt_id, day
    from sightings
    where first_place_answers is null and position_count > 2
  ),
  open_answers as (
    select pr.prompt_id, (pr.created_at at time zone 'utc')::date as day,
           pr.model_used, pr.platform, pr.region, pr.competitor_mentions,
           row_number() over (
             partition by pr.prompt_id, pr.platform, pr.model_used, pr.region,
                          (pr.created_at at time zone 'utc')::date
             order by pr.created_at desc, pr.id desc) as later
    from public.prompt_results pr
    where pr.brand_id = p_brand_id
      and pr.prompt_id = any (array(select distinct o.prompt_id from open_rows o))
      and pr.created_at >= (select min(o.day) from open_rows o)::timestamp at time zone 'utc'
      and pr.created_at < ((select max(o.day) from open_rows o) + 1)::timestamp at time zone 'utc'
  ),
  open_firsts as (
    select a.prompt_id, a.day, a.model_used, a.platform, a.region,
           cm.value->>'competitor_id' as competitor_id, count(*)::integer as firsts
    from open_answers a
    join public.prompts m on m.id = a.prompt_id
    cross join lateral jsonb_array_elements(coalesce(a.competitor_mentions, '[]'::jsonb)) cm
    -- The day's later answers replace its earlier ones (00638).
    where a.later <= m.daily_runs
      and (cm.value->>'mention_position')::numeric = 1
    group by a.prompt_id, a.day, a.model_used, a.platform, a.region, cm.value->>'competitor_id'
  ),
  rival_rows as materialized (
    select s.competitor_id, s.prompt_id, s.day, s.model_used, s.platform, s.region,
           case
             when s.first_place_answers is not null then s.first_place_answers
             when s.position_count = 1 then 1
             when s.position_count = 2 then
               case when s.sum_inv_position = 2 then 2
                    when s.sum_inv_position > 1 then 1
                    else 0 end
             else coalesce(o.firsts, 0)
           end as firsts
    from sightings s
    left join open_firsts o
      on s.first_place_answers is null
     and o.prompt_id = s.prompt_id
     and o.day = s.day
     and o.competitor_id = s.competitor_id::text
     and coalesce(o.platform, '') = coalesce(s.platform, '')
     and coalesce(o.model_used, '') = coalesce(s.model_used, '')
     and coalesce(o.region, '') = coalesce(s.region, '')
  ),
  -- The answers that put one of these brands first: two names that start at
  -- the same word share the place, so a cell never counts past its answers.
  cells as (
    select x.model_used, x.platform, least(sum(x.answers), sum(x.firsts)) as placed
    from (
      select prompt_id, day, model_used, platform, region, answers, firsts from brand_rows
      union all
      select prompt_id, day, model_used, platform, region, 0, firsts from rival_rows
    ) x
    group by x.prompt_id, x.day, x.model_used, x.platform, x.region
  ),
  engine_brand as (
    select model_used, platform, sum(answers) as answers, sum(firsts) as firsts
    from brand_rows
    group by model_used, platform
  ),
  engine_rivals as (
    select model_used, platform, competitor_id, sum(firsts) as firsts
    from rival_rows
    group by model_used, platform, competitor_id
  ),
  prompt_brand as (
    select prompt_id, sum(answers) as answers, sum(firsts) as firsts
    from brand_rows
    group by prompt_id
  ),
  -- Each prompt's rival with the most firsts; the id settles a tie.
  prompt_leader as (
    select distinct on (r.prompt_id) r.prompt_id, r.competitor_id, r.firsts
    from (
      select prompt_id, competitor_id, sum(firsts) as firsts
      from rival_rows
      group by prompt_id, competitor_id
    ) r
    order by r.prompt_id, r.firsts desc, r.competitor_id
  ),
  behind as (
    select l.prompt_id, l.competitor_id, l.firsts as rival_firsts,
           b.answers, coalesce(b.firsts, 0) as brand_firsts,
           row_number() over (
             order by l.firsts - coalesce(b.firsts, 0) desc, l.firsts desc, l.prompt_id) as place
    from prompt_leader l
    join prompt_brand b on b.prompt_id = l.prompt_id
    where l.firsts > coalesce(b.firsts, 0)
  ),
  listed as materialized (
    select * from behind where place <= greatest(p_prompt_limit, 0)
  ),
  -- Per engine, the listed prompts' two counts, for the platforms the rival leads on.
  listed_engines as (
    select e.prompt_id,
           jsonb_agg(jsonb_build_object(
             'model_used', e.model_used,
             'platform',   e.platform,
             'rival',      e.rival,
             'brand',      e.brand)) as engines
    from (
      select u.prompt_id, u.model_used, u.platform,
             sum(u.rival) as rival, sum(u.brand) as brand
      from (
        select r.prompt_id, r.model_used, r.platform, r.firsts as rival, 0 as brand
        from rival_rows r
        join listed l on l.prompt_id = r.prompt_id and l.competitor_id = r.competitor_id
        union all
        select b.prompt_id, b.model_used, b.platform, 0, b.firsts
        from brand_rows b
        join listed l on l.prompt_id = b.prompt_id
      ) u
      group by u.prompt_id, u.model_used, u.platform
    ) e
    where e.rival > 0
    group by e.prompt_id
  )
  select jsonb_build_object(
    'complete', not exists (select 1 from brand_rows where firsts is null),
    'tracked',  v_tracked,
    'prompts',  (select count(*) from prompt_brand),
    'answers',  coalesce((select sum(answers) from engine_brand), 0),
    'placed',   coalesce((select sum(placed) from cells), 0),
    'engines',  coalesce(
      (select jsonb_agg(jsonb_build_object(
                'model_used', model_used,
                'platform',   platform,
                'answers',    answers,
                'brand',      coalesce(firsts, 0)))
       from engine_brand), '[]'::jsonb),
    'rivals', coalesce(
      (select jsonb_agg(jsonb_build_object(
                'competitor_id', competitor_id,
                'model_used',    model_used,
                'platform',      platform,
                'firsts',        firsts))
       from engine_rivals where firsts > 0), '[]'::jsonb),
    'behind_total', (select count(*) from behind),
    'behind', coalesce(
      (select jsonb_agg(jsonb_build_object(
                'prompt_id',     l.prompt_id,
                'text',          p.text,
                'competitor_id', l.competitor_id,
                'answers',       l.answers,
                'rival',         l.rival_firsts,
                'brand',         l.brand_firsts,
                'engines',       coalesce(e.engines, '[]'::jsonb)) order by l.place)
       from listed l
       join public.prompts p on p.id = l.prompt_id
       left join listed_engines e on e.prompt_id = l.prompt_id), '[]'::jsonb)
  )
  into v_result;

  return v_result;
end;
$$;

revoke all on function public.insights_chosen_first_daily(uuid, text[], date, date, text[], text, uuid, integer)
  from public, anon;
grant execute on function public.insights_chosen_first_daily(uuid, text[], date, date, text[], text, uuid, integer)
  to authenticated, service_role;

comment on function public.insights_chosen_first_daily(uuid, text[], date, date, text[], text, uuid, integer) is
  'Chosen first (00708): of the answers to the prompts of these intents, how many name the brand, and each live competitor, before every other tracked brand, per engine, with the prompts where a rival is first more often. Null for a brand the caller can''t see.';
