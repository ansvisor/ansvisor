-- ============================================================================
-- 00825: A simulation is of one prompt in one country
-- ============================================================================
-- A prompt can be tracked in several countries, and each has AI answers of its
-- own (prompt_results.region). A result is now of one prompt in one of them,
-- so two countries' answers never mix: what is chosen (simulation_prompts) and
-- what is predicted (simulation_predictions) get the country, and the four
-- functions that list prompts keep them apart. '' is a prompt tracked in none.
-- The month's allowance (00823) holds the number the server gives it, now one
-- for each prompt and country.
--
-- Schema only. Both tables are new and empty wherever the feature was never
-- on, so the columns and the new keys are in at once.

set lock_timeout = '3s';

-- ── 1. What is chosen, and what is predicted ────────────────────────────────
alter table public.simulation_prompts
  add column if not exists region text not null default '';
alter table public.simulation_prompts
  drop constraint if exists simulation_prompts_pkey,
  add constraint simulation_prompts_pkey primary key (prompt_id, region);

alter table public.simulation_predictions
  add column if not exists region text not null default '';
-- Not among the columns granted by name in 00813.
grant select (region) on table public.simulation_predictions to authenticated;

drop index if exists public.simulation_predictions_key;
create unique index if not exists simulation_predictions_place_key
  on public.simulation_predictions (run_id, prompt_id, region, platform, stage);

comment on column public.simulation_prompts.region is
  'The country it is simulated in, as in prompts.regions; '''' for a prompt tracked in none (00825).';
comment on column public.simulation_predictions.region is
  'The country its answers are from, as in prompt_results.region; '''' for none (00825).';

-- ── 2. How each prompt stands ───────────────────────────────────────────────
create or replace function public.simulation_prompt_standing(
  p_brand_id uuid,
  p_day_from date,
  p_day_to   date
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with own as (
    select d.prompt_id, coalesce(d.region, '') as region, d.platform,
           sum(d.answer_count) as answers,
           sum(coalesce(d.mention_answers, 0)) as named
    from public.insights_prompt_daily d
    where d.brand_id = p_brand_id
      and d.day between p_day_from and p_day_to
    group by d.prompt_id, coalesce(d.region, ''), d.platform
  ),
  rival as (
    select distinct c.prompt_id, coalesce(c.region, '') as region, c.platform
    from public.insights_competitor_prompt_daily c
    where c.brand_id = p_brand_id
      and c.day between p_day_from and p_day_to
      and c.mention_answers > 0
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'prompt_id', o.prompt_id,
           'region', o.region,
           'platform', o.platform,
           'answers', o.answers,
           'named', o.named,
           'rival', r.prompt_id is not null)), '[]'::jsonb)
  from own o
  left join rival r on r.prompt_id = o.prompt_id
    and r.region = o.region
    and r.platform = o.platform
$$;

revoke all on function public.simulation_prompt_standing(uuid, date, date)
  from public, anon, authenticated;
grant execute on function public.simulation_prompt_standing(uuid, date, date) to service_role;

comment on function public.simulation_prompt_standing(uuid, date, date) is
  'Customer simulation (00815, 00825): per prompt, country and platform over the days, the answers, those naming the brand and whether one names a tracked competitor. For the API only.';

-- ── 3. When each was last simulated ─────────────────────────────────────────
create or replace function public.simulation_prompts_done(p_brand_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(d.prompt_id::text || '@' || d.region, d.at), '{}'::jsonb)
  from (
    select p.prompt_id, p.region, max(r.finished_at) as at
    from public.simulation_runs r
    join public.simulation_predictions p on p.run_id = r.id
    where r.brand_id = p_brand_id
      and r.status = 'done'
      and p.prompt_id is not null
    group by p.prompt_id, p.region
  ) d
$$;

revoke all on function public.simulation_prompts_done(uuid) from public, anon, authenticated;
grant execute on function public.simulation_prompts_done(uuid) to service_role;

comment on function public.simulation_prompts_done(uuid) is
  'Customer simulation (00820, 00825): when each prompt was last in a finished run, by its id and country (id@TR). For the API only.';

-- ── 4. Every simulated prompt, a page at a time ─────────────────────────────
create or replace function public.simulation_history(
  p_brand_id uuid,
  p_search   text,
  p_topic_id uuid,
  p_limit    integer,
  p_offset   integer
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with made as (
    select p.id, p.run_id, p.prompt_text, p.topic_id, p.region, r.finished_at,
           coalesce(p.prompt_id::text, p.prompt_text) || '@' || p.region as key
    from public.simulation_runs r
    join public.simulation_predictions p on p.run_id = r.id
    where r.brand_id = p_brand_id
      and r.status = 'done'
  ),
  runs as (
    select key, run_id, max(finished_at) as ran_at
    from made
    group by key, run_id
  ),
  prompts as (
    select key, count(*) as times, max(ran_at) as ran_at,
           (array_agg(run_id order by ran_at desc))[1] as run_id,
           jsonb_agg(ran_at order by ran_at desc) as dates
    from runs
    group by key
  ),
  latest as (
    select p.key, p.times, p.ran_at, p.dates,
           min(m.prompt_text) as prompt_text,
           (array_agg(m.topic_id))[1] as topic_id,
           min(m.region) as region,
           jsonb_agg(m.id order by m.id) as ids
    from prompts p
    join made m on m.key = p.key and m.run_id = p.run_id
    group by p.key, p.times, p.ran_at, p.dates
  ),
  found as (
    select *
    from latest
    where (coalesce(p_search, '') = ''
           or strpos(lower(prompt_text), lower(p_search)) > 0)
      and (p_topic_id is null or topic_id = p_topic_id)
  ),
  page as (
    select *
    from found
    order by ran_at desc, prompt_text, key
    limit p_limit offset p_offset
  )
  select jsonb_build_object(
    'total', (select count(*) from found),
    'topics', (
      select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.name),
                      '[]'::jsonb)
      from public.topics t
      where t.id in (select l.topic_id from latest l)
    ),
    -- Those of the whole list: whether a row's country has to be named.
    'regions', (
      select coalesce(jsonb_agg(distinct l.region), '[]'::jsonb) from latest l
    ),
    'rows', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'times', g.times, 'dates', g.dates, 'ids', g.ids)
               order by g.ran_at desc, g.prompt_text, g.key), '[]'::jsonb)
      from page g
    )
  )
$$;

revoke all on function public.simulation_history(uuid, text, uuid, integer, integer)
  from public, anon, authenticated;
grant execute on function public.simulation_history(uuid, text, uuid, integer, integer)
  to service_role;

comment on function public.simulation_history(uuid, text, uuid, integer, integer) is
  'Customer simulation (00821, 00825): each simulated prompt once for each country, with its latest finished run''s predictions and every run''s date. For the API only.';

-- ── 5. The same in short, to switch between ─────────────────────────────────
create or replace function public.simulation_tried_prompts(p_brand_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with made as (
    select p.id, p.prompt_id, p.prompt_text, p.topic_id, p.region, p.stage, p.platform,
           coalesce(p.prompt_id::text, p.prompt_text) || '@' || p.region as key,
           rank() over (
             partition by coalesce(p.prompt_id::text, p.prompt_text) || '@' || p.region
             order by r.finished_at desc, r.id
           ) as nth
    from public.simulation_runs r
    join public.simulation_predictions p on p.run_id = r.id
    where r.brand_id = p_brand_id
      and r.status = 'done'
  ),
  latest as (
    select key,
           (array_agg(prompt_id))[1] as prompt_id,
           min(prompt_text) as prompt_text,
           (array_agg(topic_id))[1] as topic_id,
           min(region) as region,
           min(stage) as stage,
           jsonb_object_agg(platform, id) as platforms
    from made
    where nth = 1
    group by key
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'key', l.key,
           'promptId', l.prompt_id,
           'text', l.prompt_text,
           'region', l.region,
           'topic', case when t.id is null then null
                         else jsonb_build_object('id', t.id, 'name', t.name) end,
           'regions', coalesce(to_jsonb(q.regions), '[]'::jsonb),
           'tags', coalesce(to_jsonb(q.tags), '[]'::jsonb),
           'stage', l.stage,
           'platforms', l.platforms)
           order by t.name nulls last, l.prompt_text, l.key), '[]'::jsonb)
  from latest l
  left join public.topics t on t.id = l.topic_id
  left join public.prompts q on q.id = l.prompt_id
$$;

revoke all on function public.simulation_tried_prompts(uuid) from public, anon, authenticated;
grant execute on function public.simulation_tried_prompts(uuid) to service_role;

comment on function public.simulation_tried_prompts(uuid) is
  'Customer simulation (00822, 00825): each simulated prompt once for each country, with its latest finished run''s prediction on each platform. For the API only.';

reset lock_timeout;

notify pgrst, 'reload schema';
