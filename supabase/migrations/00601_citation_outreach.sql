-- ============================================================================
-- 00601: Citations › Outreach list
-- ============================================================================
-- The outside sites AI answers cite when they name a competitor and leave the
-- brand out, with the pages cited, so a PR or SEO team has a work list: for
-- each site, its pages, the prompts it was cited on, the competitors those
-- answers named, how many answers and when it was last cited.
--
-- A site is listed by Competitor Gaps' rule (00203, 00426, 00541), so the
-- two tabs agree:
--
--   * an answer has the brand in it when it names the brand or cites one of
--     its sites; it has a competitor in it when it names one;
--   * the site is neither the brand's nor a competitor's (the app sends both
--     domain lists, as for Competitor Gaps: their current state, merged
--     competitors' sites included);
--   * it is cited in at least p_min_answers answers that name a competitor
--     and not the brand, and in no answer of the window the brand is in.
--
-- Two steps:
--
--   1. Which sites, and how many answers: from Competitor Gaps' daily
--      rollups (citation_gap_domain_daily, 00203), as citation_gap_domains_daily
--      reads them. A single-prompt filter, which the rollups don't carry,
--      reads that prompt's answers and citations instead, as on the other
--      tabs.
--   2. For the sites picked only: their pages cited in the window's answers
--      that name a competitor and not the brand (citation_urls by domain,
--      then the brand's citations of those pages), with each answer's prompt
--      and the competitors it names.
--
-- Measured on a local Postgres 14 copy of the tables with synthetic rows (a
-- brand with 2,000 prompts on 3 engines for 30 days: 180,000 answers and 1.46
-- million citations; warm, a cold first read in brackets):
--
--   window                     sites listed   this function    every citation read
--   30 days                    2              0.08 s (0.7)     6.2-7.8 s
--   7 days                     200            0.11 s (0.4-1.4)
--   latest day                 200            0.09 s (0.4-1.1)
--   30 days, one engine        200            0.10 s
--   30 days, one topic         200            0.15 s (0.8-1.3)
--   30 days, one prompt (raw)  200            0.24 s (0.4)
--
-- Picking the sites from every citation of the window came near the 8 s
-- statement timeout, so step 1 reads the rollups. No index is added: step 1
-- reads the rollups' (brand_id, day) index, step 2 citation_urls_domain_idx
-- and the citation indexes (00067).
--
-- At most p_limit sites (200 unless given, 500 at most), most answers first;
-- each with its 20 pages and 20 prompts cited most, the full counts beside
-- them, and on every row how many sites qualified in all. Windows are whole
-- UTC days, as the Citations tabs' rollups.
--
-- Only what AI answers cite is read: no contact address or person's details.
--
-- Schema and functions only (CLAUDE.md rule 2): no row is written here.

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
  -- Their pages (citation_urls by domain) cited in the window's answers that
  -- name a competitor and not the brand (a picked site is in no answer the
  -- brand is in); only the picked prompt's answers when one is picked.
  gap as materialized (
    select c.prompt_result_id as rid, cu.domain as d, cu.url, cu.title,
           pr.prompt_id, pr.created_at, pr.competitor_mentions as rivals
    from picked k
    join public.citation_urls cu on cu.domain = k.d
    join public.prompt_result_citations c on c.url_id = cu.id and c.brand_id = p_brand_id
    join public.prompt_results pr on pr.id = c.prompt_result_id
    where (v_from is null or c.created_at >= v_from)
      and (v_to   is null or c.created_at < v_to)
      and (not v_raw or c.prompt_result_id in (select r.rid from res r))
      and pr.brand_id = p_brand_id
      and pr.platform <> 'chatgpt-shopping'
      and coalesce(pr.mention_count, 0) = 0
      and jsonb_typeof(pr.competitor_mentions) = 'array'
      and jsonb_path_exists(pr.competitor_mentions, '$[*] ? (@.mention_count > 0)')
      and (p_models     is null or pr.model_used = any(p_models))
      and (p_regions    is null or pr.region = any(p_regions))
      and (p_prompt_ids is null or pr.prompt_id = any(p_prompt_ids))
      and (p_topic_ids  is null or pr.prompt_id in (
            select pp.id from public.prompts pp where pp.topic_id = any(p_topic_ids)))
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
  'Citations › Outreach list (00601): third-party sites cited in at least p_min_answers answers that name a competitor and not the brand, and in none the brand is in (Competitor Gaps'' rule, from its daily rollups, or a single prompt from the raw rows), over whole UTC days. Per site: answers, last cited, competitors named, its 20 pages and 20 prompts cited most with full counts, and the sites qualifying in all. Read-only, and nothing for a brand the caller can''t see.';
