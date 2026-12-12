-- ============================================================================
-- 00611: Citations › Outreach list reads the brand's own cited pages
-- ============================================================================
-- citation_outreach (00601) failed with "Couldn't load the outreach list"
-- after a long wait on a live brand (owner report, 12 Dec 2026).
--
-- Step 2 read the picked sites' pages from citation_urls by domain, then
-- probed each page for this brand's citations. citation_urls is shared by
-- every brand, so that work grew with every brand's pages on the picked
-- sites, whatever the window. On a local copy with 320,000 such pages, a
-- one-day list probed all of them (about a million buffer reads) for 1,985
-- citations. The planner takes this path when it reads a site as having
-- few pages, and the sites cited most have the most pages.
--
-- Step 2 now starts from the pages this brand cited around the window, from
-- its daily URL rollups (citation_url_daily, refreshed in the same
-- transaction as the gap rollups step 1 reads). It reads their sites by
-- key, keeps those on the picked sites, then their citations in the window,
-- then each citation's answer by key. Each step is materialized, and the
-- answers are read per citation (LATERAL … LIMIT 1): the planner reads the
-- answer filters as matching about one row, and left free it started from
-- the brand's answers and scanned every citation for each of them (10 to
-- 90 seconds in local runs). The work now follows the brand's own pages.
--
-- The rows returned don't change. The rollups are only the candidate pages,
-- a superset: a day either side of the window (a rollup's day is its
-- answer's, the window reads the citation's time), and no topic filter (a
-- prompt's topic can move before its rollups are rebuilt). The window and
-- every filter are applied to the raw rows as before. Local runs returned
-- the same rows as 00601 over 1, 7 and 30 days, one model and one prompt.
--
-- Local runs on synthetic data (one brand of 27,000 answers, 30 other
-- brands, up to 1.76 million pages) did not reproduce the live timeout:
-- 00601 took 0.13 to 1.8 s there, this version 0.04 to 0.8 s.
--
-- Schema and functions only (CLAUDE.md rule 2): no row is written here and
-- no index is added (it reads citation_url_daily's (brand_id, day) index,
-- citation_urls' and prompt_results' primary keys, and
-- prompt_result_citations' (url_id, brand_id) index).

create or replace function public.citation_outreach(
  p_brand_id uuid,
  p_day_from date default null,
  p_day_to date default null,
  p_models text[] default null,
  p_regions text[] default null,
  p_topic_ids uuid[] default null,
  p_prompt_ids uuid[] default null,
  p_brand_domains text[] default '{}',
  p_competitor_domains text[] default '{}',
  p_min_answers integer default 2,
  p_limit integer default 200
)
returns table (
  domain text,
  answers bigint,
  last_seen timestamptz,
  competitors text[],
  pages jsonb,
  page_count bigint,
  prompts jsonb,
  prompt_count bigint,
  total_domains bigint
)
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
as $$
#variable_conflict use_column
declare
  v_from  timestamptz := p_day_from::timestamp at time zone 'UTC';
  v_to    timestamptz := (p_day_to + 1)::timestamp at time zone 'UTC';
  v_min   integer := greatest(coalesce(p_min_answers, 2), 1);
  v_limit integer := least(greatest(coalesce(p_limit, 200), 1), 500);
  -- A single-prompt filter picks the sites from the raw rows (step 1).
  v_raw   boolean := p_prompt_ids is not null;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return;
  end if;

  -- An end bound after now() excludes nothing, but it makes the planner
  -- estimate ~1 row for recent windows (00111).
  if v_to > now() then
    v_to := null;
  end if;

  return query
  with
  -- ── 1. Which sites ─────────────────────────────────────────────────────────
  -- From the daily rollups, unless a prompt is picked.
  rolled as (
    select d.domain as dm,
           sum(d.gap_answers)::bigint as n,
           sum(d.present_answers)::bigint as pa,
           max(d.day) filter (where d.gap_answers > 0) as last_day
    from public.citation_gap_domain_daily d
    where not v_raw
      and d.brand_id = p_brand_id
      and (p_day_from is null or d.day >= p_day_from)
      and (p_day_to   is null or d.day <= p_day_to)
      and (p_models    is null or d.model_used = any(p_models))
      and (p_regions   is null or d.region = any(p_regions))
      and (p_topic_ids is null or d.topic_id = any(p_topic_ids))
    group by d.domain
  ),
  -- Or from the picked prompt's answers and their citations.
  res as materialized (
    select pr.id as rid,
           pr.created_at,
           coalesce(pr.mention_count, 0) > 0 as we_mention,
           coalesce(
             jsonb_path_exists(pr.competitor_mentions, '$[*] ? (@.mention_count > 0)'),
             false
           ) as comp_present
    from public.prompt_results pr
    where v_raw
      and pr.brand_id = p_brand_id
      and pr.prompt_id = any(p_prompt_ids)
      and pr.platform <> 'chatgpt-shopping'
      and (v_from      is null or pr.created_at >= v_from)
      and (v_to        is null or pr.created_at < v_to)
      and (p_models    is null or pr.model_used = any(p_models))
      and (p_regions   is null or pr.region = any(p_regions))
      and (p_topic_ids is null or pr.prompt_id in (
            select pp.id from public.prompts pp where pp.topic_id = any(p_topic_ids)))
  ),
  adom as materialized (
    select distinct c.prompt_result_id as rid, cu.domain as d
    from public.prompt_result_citations c
    join public.citation_urls cu on cu.id = c.url_id
    where c.prompt_result_id in (select r.rid from res r)
  ),
  dtags as materialized (
    select s.d,
      exists (select 1 from unnest(p_brand_domains) e
              where s.d = e or right(s.d, length(e) + 1) = '.' || e) as is_you
    from (select distinct ad.d from adom ad) s
  ),
  -- The answers citing one of the brand's sites.
  you as (
    select distinct ad.rid from adom ad join dtags t on t.d = ad.d and t.is_you
  ),
  flags as materialized (
    select r.rid,
           r.created_at,
           r.we_mention or y.rid is not null as present,
           r.comp_present
    from res r
    left join you y on y.rid = r.rid
  ),
  raw_rows as (
    select ad.d as dm,
           count(*) filter (where f.comp_present and not f.present) as n,
           count(*) filter (where f.present) as pa,
           ((max(f.created_at) filter (where f.comp_present and not f.present))
             at time zone 'UTC')::date as last_day
    from adom ad
    join flags f on f.rid = ad.rid
    group by ad.d
  ),
  -- Third-party sites in no answer the brand is in, with enough gap answers.
  picked as materialized (
    select c.dm as d, c.n, c.last_day, count(*) over () as total
    from (select * from rolled union all select * from raw_rows) c
    where c.pa = 0
      and c.n >= v_min
      and not exists (select 1 from unnest(p_brand_domains) e
                      where c.dm = e or right(c.dm, length(e) + 1) = '.' || e)
      and not exists (select 1 from unnest(p_competitor_domains) e
                      where c.dm = e or right(c.dm, length(e) + 1) = '.' || e)
    order by c.n desc, c.last_day desc nulls last, c.dm
    limit v_limit
  ),
  -- ── 2. The picked sites' pages, prompts and competitors ───────────────────
  -- The brand's own cited pages first, from its daily URL rollups: never
  -- the picked sites' pages, which are every brand's (00611). A superset:
  -- a day either side, no topic filter; the raw rows below decide.
  own_urls as materialized (
    select distinct u.url_id
    from public.citation_url_daily u
    where u.brand_id = p_brand_id
      and (p_day_from is null or u.day >= p_day_from - 1)
      and (p_day_to   is null or u.day <= p_day_to + 1)
      and (p_models  is null or u.model_used = any(p_models))
      and (p_regions is null or u.region = any(p_regions))
  ),
  -- Each of those pages' site, by its key.
  own_pages as materialized (
    select cu.id, cu.domain, cu.url, cu.title
    from own_urls ou
    join public.citation_urls cu on cu.id = ou.url_id
  ),
  picked_pages as materialized (
    select op.id, op.domain, op.url, op.title
    from own_pages op
    where op.domain in (select k.d from picked k)
  ),
  -- Those pages' citations in the window (only the picked prompt's
  -- answers when one is picked).
  gap_cits as materialized (
    select c.prompt_result_id as rid, pp.domain as d, pp.url, pp.title
    from picked_pages pp
    join public.prompt_result_citations c on c.url_id = pp.id and c.brand_id = p_brand_id
    where (v_from is null or c.created_at >= v_from)
      and (v_to   is null or c.created_at < v_to)
      and (not v_raw or c.prompt_result_id in (select r.rid from res r))
  ),
  -- Those cited in answers that name a competitor and not the brand (a
  -- picked site is in no answer the brand is in). Each citation reads its
  -- answer by its key: the planner reads these answer filters as matching
  -- almost nothing, and free to choose it starts from the brand's answers
  -- and scans every citation above once for each of them (LIMIT 1 keeps
  -- the subquery from being flattened into a reorderable join).
  gap as materialized (
    select gc.rid, gc.d, gc.url, gc.title,
           pr.prompt_id, pr.created_at, pr.rivals
    from gap_cits gc
    cross join lateral (
      select r.prompt_id, r.created_at, r.competitor_mentions as rivals
      from public.prompt_results r
      where r.id = gc.rid
        and r.brand_id = p_brand_id
        and r.platform <> 'chatgpt-shopping'
        and coalesce(r.mention_count, 0) = 0
        and jsonb_typeof(r.competitor_mentions) = 'array'
        and jsonb_path_exists(r.competitor_mentions, '$[*] ? (@.mention_count > 0)')
        and (p_models     is null or r.model_used = any(p_models))
        and (p_regions    is null or r.region = any(p_regions))
        and (p_prompt_ids is null or r.prompt_id = any(p_prompt_ids))
        and (p_topic_ids  is null or r.prompt_id in (
              select pp.id from public.prompts pp where pp.topic_id = any(p_topic_ids)))
      limit 1
    ) pr
  ),
  seen as (
    select g.d, max(g.created_at) as at from gap g group by g.d
  ),
  page_counts as (
    select g.d, g.url, g.title,
           count(distinct g.rid) as n,
           row_number() over (
             partition by g.d order by count(distinct g.rid) desc, g.url
           ) as rk
    from gap g
    group by g.d, g.url, g.title
  ),
  page_lists as (
    select pc.d,
           jsonb_agg(
             jsonb_build_object('url', pc.url, 'title', pc.title, 'answers', pc.n)
             order by pc.rk
           ) filter (where pc.rk <= 20) as list,
           count(*) as cnt
    from page_counts pc
    group by pc.d
  ),
  prompt_counts as (
    select g.d, pp.id, pp.text,
           count(distinct g.rid) as n,
           row_number() over (
             partition by g.d order by count(distinct g.rid) desc, pp.text, pp.id
           ) as rk
    from gap g
    join public.prompts pp on pp.id = g.prompt_id
    group by g.d, pp.id, pp.text
  ),
  prompt_lists as (
    select pc.d,
           jsonb_agg(
             jsonb_build_object('id', pc.id, 'text', pc.text, 'answers', pc.n)
             order by pc.rk
           ) filter (where pc.rk <= 20) as list,
           count(*) as cnt
    from prompt_counts pc
    group by pc.d
  ),
  -- The competitors those answers name, by their current name.
  rival_names as (
    select x.d, array_agg(distinct x.cname order by x.cname) as names
    from (
      select a.d,
             case when co.id is not null
                  then coalesce(nullif(trim(co.name), ''), 'Competitor')
                  else coalesce(nullif(trim(m.e ->> 'name'), ''), 'Competitor')
             end as cname
      from (select distinct on (g.d, g.rid) g.d, g.rivals from gap g) a,
      lateral jsonb_array_elements(a.rivals) m(e)
      left join public.competitors co
        on co.brand_id = p_brand_id and co.id::text = m.e ->> 'competitor_id'
      where coalesce((m.e ->> 'mention_count')::numeric, 0) > 0
    ) x
    group by x.d
  )
  select k.d,
         k.n,
         s.at,
         coalesce(rn.names, '{}'::text[]),
         coalesce(pl.list, '[]'::jsonb),
         coalesce(pl.cnt, 0)::bigint,
         coalesce(ql.list, '[]'::jsonb),
         coalesce(ql.cnt, 0)::bigint,
         k.total
  from picked k
  left join seen s on s.d = k.d
  left join page_lists pl on pl.d = k.d
  left join prompt_lists ql on ql.d = k.d
  left join rival_names rn on rn.d = k.d
  order by k.n desc, s.at desc nulls last, k.d;
end;
$$;

revoke all on function public.citation_outreach(
  uuid, date, date, text[], text[], uuid[], uuid[], text[], text[], integer, integer
) from public, anon;
grant execute on function public.citation_outreach(
  uuid, date, date, text[], text[], uuid[], uuid[], text[], text[], integer, integer
) to authenticated, service_role;

comment on function public.citation_outreach(
  uuid, date, date, text[], text[], uuid[], uuid[], text[], text[], integer, integer
) is
  'Citations › Outreach list (00601, 00611): third-party sites cited in at least p_min_answers answers that name a competitor and not the brand, and in none the brand is in (Competitor Gaps'' rule, from its daily rollups, or a single prompt from the raw rows), over whole UTC days. Per site: answers, last cited, competitors named, its 20 pages and 20 prompts cited most with full counts, and the sites qualifying in all. Read-only, and nothing for a brand the caller can''t see.';
