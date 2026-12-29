-- 00778: One row for a page's addresses in Competitor Gaps.
--
-- AI platforms add their own tags to a link (utm_source=chatgpt.com), so a
-- page cited with and without them was two rows of citation_gap_pages
-- (00776), each with a part of its answers. The addresses that differ only by
-- scheme, www, utm tags, a text fragment or the closing slash are one page.
--
-- Some answers give only a site's address, not the page. Those rows name no
-- page to work on, so they come after the ones that do.
--
-- The rest is 00776's. Function only: no table, index or data is touched.

create or replace function public.citation_gap_pages(
  p_brand_id uuid,
  p_domains text[],
  p_brand_domains text[] default '{}',
  p_competitor_id text default null,
  p_date_from timestamptz default null,
  p_date_to timestamptz default null,
  p_models text[] default null,
  p_regions text[] default null,
  p_topic_ids uuid[] default null,
  p_prompt_ids uuid[] default null,
  p_limit integer default 100,
  p_prompts integer default 10
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
as $$
#variable_conflict use_column
declare
  v_limit   integer := least(greatest(coalesce(p_limit, 100), 1), 200);
  v_prompts integer := least(greatest(coalesce(p_prompts, 10), 1), 20);
  v_named   jsonpath := case when p_competitor_id is null
                          then '$[*] ? (@.mention_count > 0)'::jsonpath
                          else '$[*] ? (@.mention_count > 0 && @.competitor_id == $id)'::jsonpath
                        end;
  v_vars    jsonb := jsonb_build_object('id', p_competitor_id);
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  -- An end bound at or after now() excludes nothing, but it makes the planner
  -- estimate ~1 row for recent windows (00111).
  if p_date_to >= now() then
    p_date_to := null;
  end if;

  return (
  with
  -- The brand's cited pages first, from its daily URL rollups: never the
  -- sites' pages, which are every brand's (00611). A superset: a day either
  -- side; the raw rows below decide.
  cited_urls as materialized (
    select distinct u.url_id
    from public.citation_url_daily u
    where u.brand_id = p_brand_id
      and (p_date_from is null or u.day >= (p_date_from at time zone 'UTC')::date - 1)
      and (p_date_to   is null or u.day <= (p_date_to at time zone 'UTC')::date + 1)
      and (p_models  is null or u.model_used = any(p_models))
      and (p_regions is null or u.region = any(p_regions))
  ),
  cited_pages as materialized (
    select cu.id, cu.domain, cu.url, cu.title
    from cited_urls c
    join public.citation_urls cu on cu.id = c.url_id
  ),
  -- The sites' pages, a video's addresses under its id.
  pages as materialized (
    select cp.id, cp.domain as d, cp.url, nullif(trim(cp.title), '') as title,
           coalesce('video:' || v.id, a.key) as page_key,
           v.id is null and a.key !~ '[/?#]' as home
    from cited_pages cp
    -- The address as a page's name: no scheme, www, utm tags, text fragment
    -- or closing slash.
    cross join lateral (
      select regexp_replace(
               regexp_replace(
                 regexp_replace(
                   regexp_replace(cp.url, '^https?://(www[.])?|#:~:.*$', '', 'gi'),
                   '(?<=[?&])utm_[a-z_]+=[^&#]*(&|(?=#|$))', '', 'gi'),
                 '[?&]+(?=#|$)', ''),
               '/(?=[?#]|$)', '') as key
    ) a
    left join lateral (
      select substring(
               cp.url from
               '(?:youtu[.]be/|/watch[?](?:[^#]*&)?v=|/(?:shorts|embed|live|v|e)/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])'
             ) as id
      where cp.domain in ('youtube.com', 'm.youtube.com', 'music.youtube.com',
                          'youtu.be', 'youtube-nocookie.com')
    ) v on true
    where cp.domain = any(p_domains)
  ),
  -- The answers citing one of the brand's own pages: the brand is in them.
  own_cited as materialized (
    select distinct c.prompt_result_id as rid
    from cited_pages cp
    join public.prompt_result_citations c on c.url_id = cp.id and c.brand_id = p_brand_id
    where exists (select 1 from unnest(p_brand_domains) e
                  where cp.domain = e or right(cp.domain, length(e) + 1) = '.' || e)
      and (p_date_from is null or c.created_at >= p_date_from)
      and (p_date_to   is null or c.created_at <= p_date_to)
  ),
  cits as materialized (
    select distinct c.prompt_result_id as rid, pg.d, pg.page_key, pg.home
    from pages pg
    join public.prompt_result_citations c on c.url_id = pg.id and c.brand_id = p_brand_id
    where (p_date_from is null or c.created_at >= p_date_from)
      and (p_date_to   is null or c.created_at <= p_date_to)
  ),
  -- Each answer read once, by its key (LIMIT 1 keeps the subquery from being
  -- flattened into a reorderable join, 00611).
  answers as materialized (
    select a.rid, pr.prompt_id, pr.named,
           pr.we_mention or exists (select 1 from own_cited oc where oc.rid = a.rid) as present
    from (select distinct c.rid from cits c) a
    cross join lateral (
      select r.prompt_id,
             coalesce(r.mention_count, 0) > 0 as we_mention,
             coalesce(jsonb_path_exists(r.competitor_mentions, v_named, v_vars), false) as named
      from public.prompt_results r
      where r.id = a.rid
        and r.brand_id = p_brand_id
        and r.platform <> 'chatgpt-shopping'
        and (p_date_from  is null or r.created_at >= p_date_from)
        and (p_date_to    is null or r.created_at <= p_date_to)
        and (p_models     is null or r.model_used = any(p_models))
        and (p_regions    is null or r.region = any(p_regions))
        and (p_prompt_ids is null or r.prompt_id = any(p_prompt_ids))
        and (p_topic_ids  is null or r.prompt_id in (
              select pp.id from public.prompts pp where pp.topic_id = any(p_topic_ids)))
      limit 1
    ) pr
  ),
  -- With the competitor and without the brand, or with the brand (and the
  -- competitor, when one is picked).
  counted as materialized (
    select c.d, c.page_key, c.home, a.prompt_id, a.present
    from cits c
    join answers a on a.rid = c.rid
    where a.named or (a.present and p_competitor_id is null)
  ),
  page_counts as (
    select n.d, n.page_key, n.home,
           count(*) filter (where not n.present) as gap,
           count(*) filter (where n.present) as present
    from counted n
    group by n.d, n.page_key, n.home
  ),
  classed as (
    select pc.*,
           case when pc.present = 0 then 'missing'
                when pc.gap = 0 then 'present'
                else 'sometimes' end as status
    from page_counts pc
  ),
  -- Each status is whole on its own, however many pages the others have.
  ranked as (
    select k.*,
           row_number() over (
             partition by k.status order by k.home, k.gap desc, k.present desc, k.d, k.page_key
           ) as place
    from classed k
  ),
  picked as materialized (
    select r.d, r.page_key, r.home, r.gap, r.present, r.status from ranked r where r.place <= v_limit
  ),
  prompt_counts as (
    select n.d, n.page_key, pp.id, pp.text,
           count(*) filter (where not n.present) as gap,
           count(*) filter (where n.present) as present
    from counted n
    join picked k on k.d = n.d and k.page_key = n.page_key
    join public.prompts pp on pp.id = n.prompt_id
    group by n.d, n.page_key, pp.id, pp.text
  ),
  prompt_ranks as (
    select q.*,
           row_number() over (
             partition by q.d, q.page_key order by q.gap desc, q.present desc, q.text, q.id
           ) as rk
    from prompt_counts q
  ),
  prompt_lists as (
    select q.d, q.page_key, count(*) as cnt,
           jsonb_agg(
             jsonb_build_object('id', q.id, 'text', q.text, 'gap', q.gap, 'present', q.present)
             order by q.rk
           ) filter (where q.rk <= v_prompts) as list
    from prompt_ranks q
    group by q.d, q.page_key
  ),
  addresses as (
    select pg.d, pg.page_key, 
           (array_agg(pg.url order by length(pg.url), pg.url))[1] as url, max(pg.title) as title
    from pages pg
    group by pg.d, pg.page_key
  )
  select jsonb_build_object(
    'missing',   (select count(*) from classed k where k.status = 'missing'),
    'sometimes', (select count(*) from classed k where k.status = 'sometimes'),
    'present',   (select count(*) from classed k where k.status = 'present'),
    'pages', coalesce((
      select jsonb_agg(
               jsonb_build_object(
                 'domain', k.d, 'url', ad.url, 'title', ad.title,
                 'gap', k.gap, 'present', k.present,
                 'prompts', coalesce(pl.list, '[]'::jsonb),
                 'prompt_count', coalesce(pl.cnt, 0))
               order by k.home, k.gap desc, k.present desc, k.d, ad.url)
      from picked k
      join addresses ad on ad.d = k.d and ad.page_key = k.page_key
      left join prompt_lists pl on pl.d = k.d and pl.page_key = k.page_key
    ), '[]'::jsonb)
  ));
end;
$$;

revoke all on function public.citation_gap_pages(uuid, text[], text[], text, timestamptz, timestamptz, text[], text[], uuid[], uuid[], integer, integer) from public, anon;
grant execute on function public.citation_gap_pages(uuid, text[], text[], text, timestamptz, timestamptz, text[], text[], uuid[], uuid[], integer, integer) to authenticated, service_role;

comment on function public.citation_gap_pages(uuid, text[], text[], text, timestamptz, timestamptz, text[], text[], uuid[], uuid[], integer, integer) is
  'Competitor Gaps'' pages (00776, 00778): the given sites'' cited pages, a page''s addresses as one, a site''s bare address last, each with the answers that name a competitor (the one picked) and don''t have the brand, the answers that have it, and its prompts; p_limit pages per status, with each status''s full count. Read-only, and nothing for a brand the caller can''t see.';

notify pgrst, 'reload schema';
