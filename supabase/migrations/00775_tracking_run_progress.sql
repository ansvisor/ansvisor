-- The answers of a run while it goes on, for Tracked Prompts and Data health.
--
-- The daily rollups fill when a run ends, so until then nothing said how far
-- it was. tracking_run_progress counts the run's answers as they land: per
-- platform, those in of those due, the prompts with one, and for the rows a
-- page shows, which platforms are in.
--
-- p_since: the UTC day's start of the run, since a prompt answered earlier
-- that day isn't asked again. Due as the run asks: the active prompts there
-- were when it started, weekly ones on their day only (p_weekday in the
-- brand's zone), without the places a platform never answers from
-- (brand_data_health's rules).
--
-- Security invoker: RLS on prompts and answers decides whose brand it is.
-- Function only: no table, index or data is touched.

create or replace function public.tracking_run_progress(
  p_brand_id uuid,
  p_since timestamptz,
  p_started_at timestamptz,
  p_weekday integer,
  p_prompt_ids uuid[] default null,
  p_platform_models jsonb default null,
  p_known_cities text[] default null
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with active as (
    select p.id, p.regions, p.platforms
    from public.prompts p
    join public.prompt_sets ps on ps.id = p.prompt_set_id
    join public.brands b on b.id = ps.brand_id
    left join public.organizations o on o.id = b.organization_id
    where ps.brand_id = p_brand_id
      and p.is_active
      and p.created_at <= p_started_at
      and not (
        p.tracking_frequency = 'weekly'
        and coalesce(p.weekly_day, 1) <> p_weekday
        -- Off the cloud every workspace has weekly tracking.
        and (o.plan = 'self_hosted' or public.weekly_tracking_allowed(o.plan, o.weekly_tracking))
      )
  ),
  listed as (
    select c.model, array_agg(c.country) as countries
    from public.cloro_countries c
    group by c.model
  ),
  answered as (
    select distinct r.prompt_id, r.platform, coalesce(r.region, '') as region
    from public.prompt_results r
    where r.brand_id = p_brand_id
      and r.created_at >= p_since
  ),
  cells as (
    select a.id as prompt_id, pl.platform, (h.prompt_id is not null) as done
    from active a
    cross join lateral unnest(a.platforms) as pl(platform)
    cross join lateral (
      select r from unnest(a.regions) as r
      union all
      select null::text where coalesce(cardinality(a.regions), 0) = 0
    ) as loc(region)
    left join listed l on l.model = p_platform_models ->> pl.platform
    left join answered h
      on h.prompt_id = a.id
     and h.platform = pl.platform
     and h.region = coalesce(loc.region, '')
    where pl.platform <> 'chatgpt-shopping'
      and (loc.region is null or strpos(loc.region, '~') = 0
           or pl.platform in ('google-aio', 'google-aimode'))
      and (loc.region is null or strpos(loc.region, '~') = 0
           or p_known_cities is null or upper(loc.region) = any (p_known_cities))
      and (loc.region is null or l.model is null
           or upper(split_part(split_part(loc.region, '~', 1), '-', 1)) = any (l.countries))
  ),
  by_platform as (
    select c.platform, count(*) as due, count(*) filter (where c.done) as received
    from cells c
    group by c.platform
  ),
  by_prompt as (
    -- A platform is in once every location of the prompt has its answer.
    select x.prompt_id,
           array_agg(x.platform order by x.platform) as due,
           coalesce(array_agg(x.platform order by x.platform) filter (where x.done), '{}') as received
    from (
      select c.prompt_id, c.platform, bool_and(c.done) as done
      from cells c
      where c.prompt_id = any (p_prompt_ids)
      group by c.prompt_id, c.platform
    ) x
    group by x.prompt_id
  )
  select jsonb_build_object(
    'platforms', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.platform, 'total', b.due, 'done', b.received)
                       order by b.platform)
      from by_platform b
    ), '[]'::jsonb),
    'prompts', (select count(distinct c.prompt_id) from cells c),
    'answered', (select count(distinct c.prompt_id) from cells c where c.done),
    'rows', coalesce((
      select jsonb_object_agg(b.prompt_id, jsonb_build_object('due', b.due, 'in', b.received))
      from by_prompt b
    ), '{}'::jsonb)
  );
$$;

comment on function public.tracking_run_progress(uuid, timestamptz, timestamptz, integer, uuid[], jsonb, text[]) is
  'A run''s answers while it goes on (00775): per platform those in of those due, the prompts with one, and for the given prompts which platforms are in. Read by Tracked Prompts and Data health. Security invoker.';

revoke execute on function public.tracking_run_progress(uuid, timestamptz, timestamptz, integer, uuid[], jsonb, text[]) from public, anon;
grant execute on function public.tracking_run_progress(uuid, timestamptz, timestamptz, integer, uuid[], jsonb, text[]) to authenticated, service_role;
