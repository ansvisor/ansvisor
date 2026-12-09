-- ============================================================================
-- 00595: Visibility › Lost this week, stored per brand
-- ============================================================================
-- visibility_lost_prompts (00591) works the week out from the prompt-grain
-- rollups on every call: 21 days of insights_prompt_daily rows (prompt ×
-- engine × region × day) and 14 of insights_competitor_prompt_daily, so its
-- cost grows with the brand's prompts. The tab ran it on every open, the
-- Portfolio once per brand on every open, the weekly e-mail and Slack Pulse
-- once per brand. Measured on a copy of the tables (Postgres 14, synthetic
-- rows: 5 engines, 1 region, 30 days; index plans, as production's):
--
--   prompts   each read, before   each read, stored   storing it (server)
--       250   0.04 s              0.001-0.02 s        0.07-0.2 s
--     2,000   0.32 s (1.2 cold)   0.001-0.02 s        0.3-1.3 s
--    20,000   17.4 s              0.001-0.02 s        9-20 s
--
-- 17.4 s is past the 8 s statement timeout signed-in reads get. A stored
-- view read the same as the live read for every brand.
--
-- The view the tab opens on (every country and topic) is now computed ahead,
-- as 00241 does for Perception: one row per brand in
-- visibility_lost_snapshots, stored by the server after it refreshes the
-- brand's rollups (each completed tracking run, answers outside a run, the
-- nightly sweep, the deleted-prompt rebuild, a recount). Reading it is one
-- primary-key lookup.
--
--   * visibility_lost_prompts_live: 00591's read, word for word, without the
--     access check; only this file's functions call it.
--   * visibility_lost_prompts: the access check, then the brand's stored
--     view when it fits the call (no country or topic; the week ends on the
--     same day, p_to or the latest rollup day; every prompt and rival it
--     lists still there under the same name); otherwise the live read. A
--     country or topic is still read live.
--   * refresh_visibility_lost_snapshot(brand): computes the view now and
--     stores it. A store that started earlier never writes over a newer one.
--   * refresh_insights_daily, which every rebuild of the rollups goes
--     through, sets the brand's stored view aside at its end (00246's way),
--     so the tab never shows older figures than the rollups hold; it is
--     otherwise 00587's, unchanged.
--
-- Schema and functions only (CLAUDE.md rule 2): no row is filled here. A
-- brand has no stored view until the server stores one (its next run, or the
-- nightly sweep); until then it reads live, as before.

-- The new table refers to brands: give up rather than queue behind a long
-- transaction.
set lock_timeout = '5s';

create table if not exists public.visibility_lost_snapshots (
  brand_id    uuid primary key references public.brands(id) on delete cascade,
  -- The week's last day the view was counted to (its as_of); null when set
  -- aside, or when the brand had no rollups.
  as_of       date,
  payload     jsonb not null,
  computed_at timestamptz not null default now()
);

comment on table public.visibility_lost_snapshots is
  'Visibility › Lost this week''s view per brand (every country and topic), as visibility_lost_prompts returns it (00595). Written by refresh_visibility_lost_snapshot, set aside (as_of null) by refresh_insights_daily.';

-- Service-role only, no policy: read through visibility_lost_prompts.
alter table public.visibility_lost_snapshots enable row level security;
revoke all on table public.visibility_lost_snapshots from anon, authenticated;
grant all on table public.visibility_lost_snapshots to service_role;

-- 00591's read, word for word, without the access check (visibility_lost_prompts keeps it).
create or replace function public.visibility_lost_prompts_live(
  p_brand_id uuid,
  p_region text default null,
  p_topic_id uuid default null,
  p_to date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
as $$
declare
  v_to date;
  v_result jsonb;
begin
  v_to := p_to;
  if v_to is null then
    select max(d.day) into v_to
    from public.insights_prompt_daily d
    where d.brand_id = p_brand_id;
  end if;

  if v_to is null then
    return jsonb_build_object(
      'complete', true, 'as_of', null, 'cells', '[]'::jsonb,
      'last_week_lost', 0, 'regained', 0);
  end if;

  with brand_prompts as (
    select p.id as prompt_id, p.text
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    where ps.brand_id = p_brand_id
      and (p_topic_id is null or p.topic_id = p_topic_id)
  ),
  brand_rows as (
    select d.prompt_id, d.platform,
           -- 0: this week, 1: last week, 2: the week before.
           ((v_to - d.day) / 7) as week,
           d.answer_count,
           coalesce(d.mention_answers, 0) as mention_answers,
           coalesce(d.sum_position, 0) as sum_position,
           coalesce(d.position_count, 0) as position_count,
           -- A row the daily refresh hasn't rewritten since 00130/00131, as
           -- chat_why_cells (00423) tells one.
           (d.mention_answers is null or d.negative_count is null) as stale
    from public.insights_prompt_daily d
    join brand_prompts bp on bp.prompt_id = d.prompt_id
    where d.brand_id = p_brand_id
      and d.day between v_to - 20 and v_to
      and d.platform is not null
      and (p_region is null or d.region = p_region)
  ),
  cells as (
    select r.prompt_id, r.platform,
           sum(r.answer_count) filter (where r.week = 0)::integer as answers0,
           sum(r.mention_answers) filter (where r.week = 0)::integer as mentions0,
           sum(r.sum_position) filter (where r.week = 0)
             / nullif(sum(r.position_count) filter (where r.week = 0), 0) as position0,
           sum(r.answer_count) filter (where r.week = 1)::integer as answers1,
           sum(r.mention_answers) filter (where r.week = 1)::integer as mentions1,
           sum(r.sum_position) filter (where r.week = 1)
             / nullif(sum(r.position_count) filter (where r.week = 1), 0) as position1,
           sum(r.answer_count) filter (where r.week = 2)::integer as answers2,
           sum(r.mention_answers) filter (where r.week = 2)::integer as mentions2,
           sum(r.sum_position) filter (where r.week = 2)
             / nullif(sum(r.position_count) filter (where r.week = 2), 0) as position2
    from brand_rows r
    group by r.prompt_id, r.platform
  ),
  judged as (
    select c.*,
           case
             when coalesce(c.answers1, 0) > 0 and coalesce(c.mentions1, 0) > 0
                  and coalesce(c.answers0, 0) > 0 then
               case
                 when coalesce(c.mentions0, 0) = 0 then 'gone'
                 when round(c.position0) - round(c.position1) >= 2 then 'dropped'
               end
           end as lost_now,
           case
             when coalesce(c.answers2, 0) > 0 and coalesce(c.mentions2, 0) > 0
                  and coalesce(c.answers1, 0) > 0
                  and (coalesce(c.mentions1, 0) = 0
                       or round(c.position1) - round(c.position2) >= 2) then true
             else false
           end as lost_last_week
    from cells c
  ),
  lost as (
    select j.* from judged j where j.lost_now is not null
  ),
  competitor_rows as (
    select cpd.prompt_id, cpd.platform, cpd.competitor_id,
           ((v_to - cpd.day) / 7) as week,
           coalesce(cpd.mention_answers, cpd.mention_count, 0) as mention_answers
    from public.insights_competitor_prompt_daily cpd
    join lost l on l.prompt_id = cpd.prompt_id and l.platform = cpd.platform
    where cpd.brand_id = p_brand_id
      and cpd.day between v_to - 13 and v_to
      and (p_region is null or cpd.region = p_region)
  ),
  competitor_cells as (
    select r.prompt_id, r.platform, r.competitor_id, c.name,
           coalesce(sum(r.mention_answers) filter (where r.week = 0), 0)::integer as mentions0,
           coalesce(sum(r.mention_answers) filter (where r.week = 1), 0)::integer as mentions1
    from competitor_rows r
    -- Live competitors only.
    join public.competitors c on c.id::text = r.competitor_id and c.brand_id = p_brand_id
    group by r.prompt_id, r.platform, r.competitor_id, c.name
  ),
  rivals as (
    select distinct on (cc.prompt_id, cc.platform)
           cc.prompt_id, cc.platform, cc.competitor_id, cc.name, cc.mentions0, cc.mentions1
    from competitor_cells cc
    where cc.mentions0 > 0
    order by cc.prompt_id, cc.platform,
             (cc.mentions0 - cc.mentions1) desc, cc.mentions0 desc, cc.name, cc.competitor_id
  )
  select jsonb_build_object(
    -- As insights_kpi_series: false while a row read predates 00130/00131's columns.
    'complete', not exists (select 1 from brand_rows r where r.stale),
    'as_of', v_to,
    'cells', coalesce((
      select jsonb_agg(x.cell order by x.gone desc, x.rate desc, x.text, x.platform)
      from (
        select l.lost_now = 'gone' as gone,
               l.mentions1::numeric / l.answers1 as rate,
               bp.text, l.platform,
               jsonb_build_object(
                 'prompt_id', l.prompt_id,
                 'text', bp.text,
                 'platform', l.platform,
                 'kind', l.lost_now,
                 'before', jsonb_build_object(
                   'answers', l.answers1, 'mentions', l.mentions1,
                   'position', round(l.position1, 1)),
                 'now', jsonb_build_object(
                   'answers', l.answers0, 'mentions', coalesce(l.mentions0, 0),
                   'position', round(l.position0, 1)),
                 'rival', case when rv.competitor_id is null then null else jsonb_build_object(
                   'competitor_id', rv.competitor_id, 'name', rv.name,
                   'mentions', rv.mentions0, 'before_mentions', rv.mentions1) end
               ) as cell
        from lost l
        join brand_prompts bp on bp.prompt_id = l.prompt_id
        left join rivals rv on rv.prompt_id = l.prompt_id and rv.platform = l.platform
        order by gone desc, rate desc, bp.text, l.platform
        limit 200
      ) x
    ), '[]'::jsonb),
    'last_week_lost', (select count(*) from judged j where j.lost_last_week),
    'regained', (
      select count(*) from judged j
      where j.lost_last_week
        and coalesce(j.answers0, 0) > 0
        and coalesce(j.mentions0, 0) > 0
        and (j.position0 is null or j.position2 is null
             or round(j.position0) - round(j.position2) < 2))
  )
  into v_result;

  return v_result;
end;
$$;

revoke all on function public.visibility_lost_prompts_live(uuid, text, uuid, date)
  from public, anon, authenticated;
grant execute on function public.visibility_lost_prompts_live(uuid, text, uuid, date)
  to service_role;

comment on function public.visibility_lost_prompts_live(uuid, text, uuid, date) is
  'Visibility › Lost this week, worked out from the prompt-grain rollups (00595: 00591''s read, without the access check). Called by visibility_lost_prompts and refresh_visibility_lost_snapshot only.';

-- The access check, then the stored view when it fits the call, else the
-- live read. Grants and signature are 00591's.
create or replace function public.visibility_lost_prompts(
  p_brand_id uuid,
  p_region text default null,
  p_topic_id uuid default null,
  p_to date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_as_of   date;
  v_payload jsonb;
  v_to      date;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  -- Only the view of every country and topic is stored.
  if p_region is null and p_topic_id is null then
    select s.as_of, s.payload into v_as_of, v_payload
    from public.visibility_lost_snapshots s
    where s.brand_id = p_brand_id;

    if v_as_of is not null then
      -- The day the week would end on, as the live read finds it.
      v_to := p_to;
      if v_to is null then
        select max(d.day) into v_to
        from public.insights_prompt_daily d
        where d.brand_id = p_brand_id;
      end if;

      -- Same week, and every prompt and rival listed still there under the
      -- same name: a prompt deleted or reworded, or a competitor deleted,
      -- merged or renamed since, changes what the live read lists.
      if v_to = v_as_of and not exists (
        select 1
        from jsonb_array_elements(v_payload->'cells') c
        left join public.prompts p on p.id = (c->>'prompt_id')::uuid
        left join public.competitors co
          on co.id::text = c->'rival'->>'competitor_id' and co.brand_id = p_brand_id
        where p.id is null
           or p.text is distinct from c->>'text'
           or (jsonb_typeof(c->'rival') = 'object'
               and (co.id is null or co.name is distinct from c->'rival'->>'name'))
      ) then
        return v_payload;
      end if;
    end if;
  end if;

  return public.visibility_lost_prompts_live(p_brand_id, p_region, p_topic_id, p_to);
end;
$$;

comment on function public.visibility_lost_prompts(uuid, text, uuid, date) is
  'Visibility › Lost this week (00591): each prompt × engine where the brand was named last week and this week isn''t, or is named 2 places lower, with the live competitor that took its place. The week ends on the latest rollup day, or on p_to. Without a country or topic, the view stored by refresh_visibility_lost_snapshot when it is still current (00595), otherwise read live from the prompt-grain rollups. Null for a brand the caller can''t see.';

-- One brand's view of every country and topic, computed now and stored. The
-- server calls it after it refreshes the brand's rollups.
create or replace function public.refresh_visibility_lost_snapshot(p_brand_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_now     timestamptz := now();
  v_payload jsonb;
begin
  -- A brand deleted meanwhile has nothing to store.
  if not exists (select 1 from public.brands b where b.id = p_brand_id) then
    return;
  end if;

  v_payload := public.visibility_lost_prompts_live(p_brand_id, null, null, null);

  insert into public.visibility_lost_snapshots as s (brand_id, as_of, payload, computed_at)
  values (p_brand_id, (v_payload->>'as_of')::date, v_payload, v_now)
  on conflict (brand_id) do update
    set as_of = excluded.as_of,
        payload = excluded.payload,
        computed_at = excluded.computed_at
    -- A slower store that started earlier never writes over a newer one, nor
    -- over a view set aside since (refresh_insights_daily).
    where s.computed_at < excluded.computed_at;
end;
$$;

revoke all on function public.refresh_visibility_lost_snapshot(uuid)
  from public, anon, authenticated;
grant execute on function public.refresh_visibility_lost_snapshot(uuid)
  to service_role;

-- ─── Refresh: 00587 plus setting the stored view aside ──────────────────────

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
begin
  -- One refresh per brand at a time; the lock releases at commit.
  perform pg_advisory_xact_lock(
    hashtextextended('refresh_insights_daily:' || p_brand_id::text, 0));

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
    negative_count, sum_position, first_place_answers, citation_links)
  select
    p_brand_id,
    (pr.created_at at time zone 'utc')::date,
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
    coalesce(sum(greatest(coalesce(jsonb_array_length(case when jsonb_typeof(pr.citations) = 'array' then pr.citations end), 0), coalesce(pr.citation_count, 0))), 0)
  from public.prompt_results pr
  where pr.brand_id = p_brand_id
    and pr.platform <> 'chatgpt-shopping'  -- #155 — isolate from Insights
    and pr.created_at >= v_from
    and pr.created_at < v_to
  group by 2, pr.model_used, pr.platform, pr.region;

  insert into public.insights_prompt_daily (
    brand_id, day, prompt_id, model_used, platform, region,
    answer_count, has_mention, has_citation,
    mention_answers, citation_answers, mentioning_answers, positive_count,
    total_mentions, total_citations, sum_inv_position, position_count,
    negative_count, sum_position, first_place_answers, citation_links,
    sum_visibility, sum_visibility_visible, max_created_at)
  select
    p_brand_id,
    (pr.created_at at time zone 'utc')::date,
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
    max(pr.created_at)
  from public.prompt_results pr
  where pr.brand_id = p_brand_id
    and pr.prompt_id is not null
    and pr.platform <> 'chatgpt-shopping'
    and pr.created_at >= v_from
    and pr.created_at < v_to
  group by 2, pr.prompt_id, pr.model_used, pr.platform, pr.region;

  insert into public.insights_competitor_daily (
    brand_id, day, competitor_id, model_used, platform, region,
    answer_count, sum_visibility, total_mentions, total_citations,
    mention_answers, citation_answers, sum_inv_position, position_count)
  select
    p_brand_id,
    (pr.created_at at time zone 'utc')::date,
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
    count(*) filter (where (cm.value->>'mention_position')::numeric > 0)
  from public.prompt_results pr,
       lateral jsonb_array_elements(coalesce(pr.competitor_mentions, '[]'::jsonb)) cm
  where pr.brand_id = p_brand_id
    and pr.platform <> 'chatgpt-shopping'
    and pr.created_at >= v_from
    and pr.created_at < v_to
    and cm.value ? 'competitor_id'
  group by 2, cm.value->>'competitor_id', pr.model_used, pr.platform, pr.region;

  -- Sightings only, as in 00098; the measures follow insights_competitor_daily.
  insert into public.insights_competitor_prompt_daily (
    brand_id, day, competitor_id, prompt_id, model_used, platform, region, mention_count,
    mention_answers, citation_answers, sum_inv_position, position_count,
    sum_visibility, total_citations)
  select
    p_brand_id,
    (pr.created_at at time zone 'utc')::date,
    cm.value->>'competitor_id',
    pr.prompt_id, pr.model_used, pr.platform, pr.region,
    sum(coalesce((cm.value->>'mention_count')::int, 0)),
    count(*) filter (where coalesce((cm.value->>'mention_count')::int, 0) > 0),
    count(*) filter (where coalesce((cm.value->>'citation_count')::int, 0) > 0),
    sum(1.0 / (cm.value->>'mention_position')::numeric)
      filter (where (cm.value->>'mention_position')::numeric > 0),
    count(*) filter (where (cm.value->>'mention_position')::numeric > 0),
    sum((cm.value->>'visibility_score')::numeric),
    coalesce(sum(coalesce((cm.value->>'citation_count')::int, 0)), 0)
  from public.prompt_results pr,
       lateral jsonb_array_elements(coalesce(pr.competitor_mentions, '[]'::jsonb)) cm
  where pr.brand_id = p_brand_id
    and pr.prompt_id is not null
    and pr.platform <> 'chatgpt-shopping'
    and pr.created_at >= v_from
    and pr.created_at < v_to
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

reset lock_timeout;
