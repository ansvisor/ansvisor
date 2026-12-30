-- How steadily AI names the brand for each group of prompts (owner,
-- 30 Dec 2026): what Content › Opportunities labels, filters and closes by.
--
-- cluster_steadiness(brand) answers one row per prompt cluster that is either
--
--   * unsteady: some of its prompts are in unsteady_prompts (00803), which
--     holds that rule. The row carries how many, their answers and the ones
--     naming the brand over 30 and 7 days, and both by day, oldest first; or
--   * steady: every one of its active prompts was named in 70% or more of the
--     last 7 days' answers, on every platform with at least 3 of them.
--
-- The rest are left out. Read by the server only. Function only: nothing is
-- stored or filled, so it applies in seconds.

set lock_timeout = '5s';

create or replace function public.cluster_steadiness(p_brand_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
as $$
  with today as (
    select (now() at time zone 'utc')::date as day
  ),
  members as (
    select m.cluster_id, m.prompt_id
    from public.prompt_clusters c
    join public.prompt_cluster_members m on m.cluster_id = c.id
    join public.prompts p on p.id = m.prompt_id and p.is_active
    where c.brand_id = p_brand_id
  ),
  unsteady as materialized (
    select m.cluster_id, m.prompt_id, u.cell ->> 'platform' as platform
    from jsonb_array_elements(public.unsteady_prompts(p_brand_id)) as u(cell)
    join members m on m.prompt_id = (u.cell ->> 'prompt_id')::uuid
  ),
  by_day as (
    select u.cluster_id, d.day, sum(d.answer_count) as answers, sum(d.mention_answers) as named
    from today t
    join public.mentions_prompt_daily d on d.brand_id = p_brand_id and d.day > t.day - 30
    join unsteady u on u.prompt_id = d.prompt_id and u.platform = d.platform
    group by u.cluster_id, d.day
  ),
  unsteady_clusters as (
    select c.cluster_id, c.prompts,
           jsonb_agg(coalesce(b.answers, 0) order by g.n) as answers,
           jsonb_agg(coalesce(b.named, 0)   order by g.n) as named
    from (
      select cluster_id, count(distinct prompt_id) as prompts
      from unsteady group by cluster_id
    ) c
    cross join generate_series(0, 29) as g(n)
    cross join today t
    left join by_day b on b.cluster_id = c.cluster_id and b.day = t.day - 29 + g.n
    group by c.cluster_id, c.prompts
  ),
  week as (
    select d.prompt_id, sum(d.answer_count) as answers, sum(d.mention_answers) as named
    from public.mentions_prompt_daily d, today t
    where d.brand_id = p_brand_id
      and d.day > t.day - 7
      and d.platform is not null
    group by d.prompt_id, d.platform
    having sum(d.answer_count) >= 3
  ),
  steady_prompts as (
    select prompt_id from week
    group by prompt_id
    having bool_and(named * 10 >= answers * 7)
  ),
  steady_clusters as (
    select m.cluster_id
    from members m
    left join steady_prompts s on s.prompt_id = m.prompt_id
    group by m.cluster_id
    having bool_and(s.prompt_id is not null)
  )
  select coalesce(jsonb_agg(r.o), '[]'::jsonb)
  from (
    select jsonb_build_object('cluster_id', cluster_id, 'prompts', prompts,
                              'answers', answers, 'named', named) as o
    from unsteady_clusters
    union all
    select jsonb_build_object('cluster_id', cluster_id, 'steady', true)
    from steady_clusters
  ) r;
$$;

revoke all on function public.cluster_steadiness(uuid) from public, anon, authenticated;
grant execute on function public.cluster_steadiness(uuid) to service_role;

comment on function public.cluster_steadiness(uuid) is
  'Per prompt cluster of a brand (00804): the prompts AI names it for only sometimes, with 30 days of answers and namings by day, or that every prompt is named steadily over the last 7 days. Server only.';

notify pgrst, 'reload schema';
