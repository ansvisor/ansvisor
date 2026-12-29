-- 00767: Competitor Gaps and the Outreach list hold more than the sites that
-- never cite the brand.
--
-- Both listed only sites cited in no answer the brand is in. A brand that AI
-- names in most answers is somewhere beside almost every site, so its lists
-- were nearly empty (4 sites of 1,134), though hundreds of answers name a
-- competitor and not the brand. The lists now hold every site cited in at
-- least two such answers, with the answers that have the brand beside them;
-- the sites that never do stay a list of their own.
--
--   * citation_gaps_daily_json adds two lists, `wide` and `missing` (one per
--     competitor). `gaps` and `sources` are as they were: the Gap source
--     class and the API read them.
--   * citation_outreach, citation_gap_domains and citation_competitor_sources
--     (the last two for a single prompt) return a count more. A function's
--     columns can't change in place, so those are dropped and made again, in
--     this transaction; a caller that reads the old columns finds them.
--
-- Functions only: no table, index or data is touched.

create or replace function public.citation_gaps_daily_json(
  p_brand_id uuid,
  p_brand_domains text[],
  p_competitor_domains text[],
  p_day_from date default null,
  p_day_to date default null,
  p_models text[] default null,
  p_regions text[] default null,
  p_topic_ids uuid[] default null,
  p_min_answers integer default 2,
  p_limit integer default 100,
  p_names integer default 6
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
set jit to 'off'
as $$
#variable_conflict use_column
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  return (
  with sums as materialized (
    select d.domain collate "C" as dm,
           sum(d.gap_answers)::bigint as ga,
           sum(d.gap_strength) as gs,
           sum(d.present_answers)::bigint as pa
    from public.citation_gap_domain_daily d
    where d.brand_id = p_brand_id
      and (p_day_from  is null or d.day >= p_day_from)
      and (p_day_to    is null or d.day <= p_day_to)
      and (p_models    is null or d.model_used = any(p_models))
      and (p_regions   is null or d.region = any(p_regions))
      and (p_topic_ids is null or d.topic_id = any(p_topic_ids))
    group by d.domain
  ),
  -- The brand's and its competitors' own sites, with their subdomains: each
  -- site's name, and what follows each of its dots, looked up in the lists.
  own as materialized (
    select unnest(p_brand_domains) as dm
    union
    select unnest(p_competitor_domains)
  ),
  excluded as materialized (
    select s.dm
    from sums s
    cross join lateral (select string_to_array(s.dm, '.') as parts) l
    cross join lateral generate_series(1, cardinality(l.parts)) i
    where array_to_string(l.parts[i:], '.') in (select o.dm from own o where o.dm is not null)
    group by s.dm
  ),
  -- Third-party sites, numbered: the numbers group faster than the names.
  sites as materialized (
    select (row_number() over ())::int as sid, s.*
    from sums s
    where not exists (select 1 from excluded e where e.dm = s.dm)
  ),
  rivals as materialized (
    select (row_number() over ())::int as rid, co.id::text as cid,
           coalesce(nullif(trim(co.name), ''), 'Competitor') as cname
    from public.competitors co
    where co.brand_id = p_brand_id
  ),
  -- Each competitor's answers per site, read once for both lists below. An
  -- answer that names a competitor is a gap or has the brand, so each of
  -- these sites is among the ones above.
  feeds as materialized (
    select s.sid, r.rid,
           -- As the answer gave it, for a competitor no longer the brand's.
           case when r.rid is null then c.competitor_name end as old_name,
           sum(c.answers)::bigint as af,
           sum(c.strength) as st,
           sum(c.gap_answers)::bigint as fg,
           bool_or(c.gap_answers > 0) as in_gap
    from public.citation_gap_competitor_daily c
    -- distinct on tells the planner a name comes once, so it hashes this
    -- short list and not the rollup.
    join (select distinct on (t.dm) t.dm, t.sid from sites t) s on s.dm = c.domain
    left join rivals r on r.cid = c.competitor_id
    where c.brand_id = p_brand_id
      and (p_day_from  is null or c.day >= p_day_from)
      and (p_day_to    is null or c.day <= p_day_to)
      and (p_models    is null or c.model_used = any(p_models))
      and (p_regions   is null or c.region = any(p_regions))
      and (p_topic_ids is null or c.topic_id = any(p_topic_ids))
    group by 1, 2, 3
  ),
  gap_sites as materialized (
    select s.sid, s.dm, s.ga, floor(s.gs * 1000 + 0.5) / 1000 as strength
    from sites s
    where s.pa = 0 and s.ga >= p_min_answers
    order by 4 desc, 3 desc, 2
    limit p_limit
  ),
  -- The competitors named in the gap answers citing each listed site.
  gap_names as (
    select n.sid, array_agg(n.cname order by n.cname) as names
    from (
      select distinct f.sid, coalesce(r.cname, f.old_name) as cname
      from feeds f
      left join rivals r on r.rid = f.rid
      where f.in_gap and f.sid in (select g.sid from gap_sites g)
    ) n
    group by n.sid
  ),
  -- The sites cited where a competitor is named and the brand isn't in the
  -- answer, whether or not other answers have both (00767).
  wide_sites as materialized (
    select s.sid, s.dm, s.ga, s.pa
    from sites s
    where s.ga >= p_min_answers
    order by s.ga desc, s.pa, s.dm
    limit p_limit
  ),
  wide_names as (
    select n.sid, array_agg(n.cname order by n.cname) as names
    from (
      select distinct f.sid, coalesce(r.cname, f.old_name) as cname
      from feeds f
      left join rivals r on r.rid = f.rid
      where f.in_gap and f.sid in (select w.sid from wide_sites w)
    ) n
    group by n.sid
  ),
  -- The same for each current competitor: the answers with it and without
  -- the brand, and those with both.
  missing as (
    select f.rid, f.sid, f.fg, f.af - f.fg as both_in,
           count(*) over (partition by f.rid) as total,
           row_number() over (partition by f.rid order by f.fg desc, f.af, f.sid) as place
    from feeds f
    where f.rid is not null and f.fg >= p_min_answers
  ),
  -- Each current competitor's strongest sites.
  sources as (
    select x.*
    from (
      select f.rid, f.sid, f.af, floor(f.st * 1000 + 0.5) / 1000 as strength,
             rank() over (partition by f.rid
                          order by floor(f.st * 1000 + 0.5) desc, f.af desc) as place
      from feeds f
      where f.rid is not null
    ) x
    where x.place <= p_limit
  ),
  named_sources as (
    select r.cid, s.dm, s.pa > 0 as in_ours, x.af, x.strength,
           row_number() over (partition by x.rid order by x.place, s.dm) as place
    from sources x
    join rivals r on r.rid = x.rid
    join sites s on s.sid = x.sid
  ),
  totals as (
    select coalesce(sum(r.answers), 0)::bigint as total_answers,
           coalesce(sum(r.present_answers), 0)::bigint as our_answer_count
    from public.citation_result_daily r
    where r.brand_id = p_brand_id
      and (p_day_from  is null or r.day >= p_day_from)
      and (p_day_to    is null or r.day <= p_day_to)
      and (p_models    is null or r.model_used = any(p_models))
      and (p_regions   is null or r.region = any(p_regions))
      and (p_topic_ids is null or r.topic_id = any(p_topic_ids))
  )
  select jsonb_build_object(
    'total_answers', t.total_answers,
    'our_answer_count', t.our_answer_count,
    'gaps', coalesce((
      select jsonb_agg(jsonb_build_object(
               'domain', g.dm, 'competitor_answers', g.ga, 'strength', g.strength,
               'competitor_names', coalesce(to_jsonb(n.names[1:p_names]), '[]'::jsonb))
             order by g.strength desc, g.ga desc, g.dm)
      from gap_sites g
      left join gap_names n on n.sid = g.sid), '[]'::jsonb),
    'wide', coalesce((
      select jsonb_agg(jsonb_build_object(
               'domain', w.dm, 'competitor_answers', w.ga, 'present_answers', w.pa,
               'competitor_names', coalesce(to_jsonb(n.names[1:p_names]), '[]'::jsonb))
             order by w.ga desc, w.pa, w.dm)
      from wide_sites w
      left join wide_names n on n.sid = w.sid), '[]'::jsonb),
    'missing', coalesce((
      select jsonb_agg(jsonb_build_object(
               'competitor_id', r.cid, 'domain', s.dm, 'gap_answers', m.fg,
               'present_answers', m.both_in, 'total_sites', m.total)
             order by r.cid, m.place)
      from missing m
      join rivals r on r.rid = m.rid
      join sites s on s.sid = m.sid
      where m.place <= p_limit), '[]'::jsonb),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object(
               'competitor_id', s.cid, 'domain', s.dm, 'answers_feeding', s.af,
               'strength', s.strength, 'appears_in_ours', s.in_ours)
             order by s.cid, s.place)
      from named_sources s
      where s.place <= p_limit), '[]'::jsonb))
  from totals t
  );
end;
$$;

-- ── The Outreach list ─────────────────────────────────────────────────────

drop function if exists public.citation_outreach(uuid, date, date, text[], text[], uuid[], uuid[], text[], text[], integer, integer);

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
  total_domains bigint,
  present_answers bigint,
  never_domains bigint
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
  -- Third-party sites with enough gap answers, whether or not another answer
  -- cites them with the brand in it.
  qualified as (
    select c.dm as d, c.n, c.pa, c.last_day
    from (select * from rolled union all select * from raw_rows) c
    where c.n >= v_min
      and not exists (select 1 from unnest(p_brand_domains) e
                      where c.dm = e or right(c.dm, length(e) + 1) = '.' || e)
      and not exists (select 1 from unnest(p_competitor_domains) e
                      where c.dm = e or right(c.dm, length(e) + 1) = '.' || e)
  ),
  -- The strongest of them all, and of those never cited where the brand is:
  -- each list is whole on its own, however many sites come before it.
  ranked as (
    select q.*,
           count(*) over () as total,
           count(*) filter (where q.pa = 0) over () as never_total,
           row_number() over w as place,
           row_number() over (partition by q.pa = 0
                              order by q.n desc, q.last_day desc nulls last, q.d) as own_place
    from qualified q
    window w as (order by q.n desc, q.last_day desc nulls last, q.d)
  ),
  picked as materialized (
    select r.d, r.n, r.pa, r.last_day, r.total, r.never_total
    from ranked r
    where r.place <= v_limit or (r.pa = 0 and r.own_place <= v_limit)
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
  -- The answers citing one of the brand's own pages: the brand is in them.
  own_cited as materialized (
    select distinct c.prompt_result_id as rid
    from own_pages op
    join public.prompt_result_citations c on c.url_id = op.id and c.brand_id = p_brand_id
    where exists (select 1 from unnest(p_brand_domains) e
                  where op.domain = e or right(op.domain, length(e) + 1) = '.' || e)
      and (v_from is null or c.created_at >= v_from)
      and (v_to   is null or c.created_at < v_to)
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
  -- Those cited in answers that name a competitor, without the brand named
  -- or one of its pages cited. Each citation reads its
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
    where not exists (select 1 from own_cited oc where oc.rid = gc.rid)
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
         k.total,
         k.pa::bigint,
         k.never_total
  from picked k
  left join seen s on s.d = k.d
  left join page_lists pl on pl.d = k.d
  left join prompt_lists ql on ql.d = k.d
  left join rival_names rn on rn.d = k.d
  order by k.n desc, s.at desc nulls last, k.d;
end;
$$;

revoke all on function public.citation_outreach(uuid, date, date, text[], text[], uuid[], uuid[], text[], text[], integer, integer) from public, anon;
grant execute on function public.citation_outreach(uuid, date, date, text[], text[], uuid[], uuid[], text[], text[], integer, integer) to authenticated, service_role;

comment on function public.citation_outreach(uuid, date, date, text[], text[], uuid[], uuid[], text[], text[], integer, integer) is
  'Citations › Outreach list (00601, 00611, 00767): third-party sites cited in at least p_min_answers answers that name a competitor and don''t have the brand, over whole UTC days, from the daily rollups or, for a single prompt, the raw rows. Per site: those answers, the answers that have the brand (present_answers), last cited, competitors named, its 20 pages and 20 prompts cited most with full counts; the sites in all, and those in no answer the brand is in (never_domains). Read-only, and nothing for a brand the caller can''t see.';

-- ── A single prompt's Competitor Gaps ──────────────────────────────────────

drop function if exists public.citation_gap_domains(uuid, text[], text[], timestamptz, timestamptz, text[], text[], uuid[], uuid[]);

create or replace function public.citation_gap_domains(
  p_brand_id uuid,
  p_brand_domains text[],
  p_competitor_domains text[],
  p_date_from timestamptz default null,
  p_date_to timestamptz default null,
  p_models text[] default null,
  p_regions text[] default null,
  p_prompt_ids uuid[] default null,
  p_topic_ids uuid[] default null
)
returns table (
  domain text,
  competitor_answers bigint,
  appears_in_ours boolean,
  strength double precision,
  competitor_names text[],
  our_answer_count bigint,
  total_answers bigint,
  present_answers bigint
)
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '96MB'
set plan_cache_mode to 'force_custom_plan'
as $$
#variable_conflict use_column
begin
  -- An end bound at or after now() excludes nothing, but it makes the
  -- planner estimate ~1 row for recent windows (see the header).
  if p_date_to >= now() then
    p_date_to := null;
  end if;

  return query
  with allowed as (
    select 1 where auth.role() = 'service_role' or public.can_access_brand(p_brand_id)
  ),
  answers as materialized (
    select pr.id as rid,
           coalesce(pr.mention_count, 0) > 0 as we_mention,
           coalesce(
             jsonb_path_exists(pr.competitor_mentions, '$[*] ? (@.mention_count > 0)'),
             false
           ) as comp_present,
           pr.competitor_mentions
    from prompt_results pr
    where exists (select 1 from allowed)
      and pr.brand_id = p_brand_id
      and pr.platform <> 'chatgpt-shopping'
      and (p_date_from  is null or pr.created_at >= p_date_from)
      and (p_date_to    is null or pr.created_at <= p_date_to)
      and (p_models     is null or pr.model_used = any(p_models))
      and (p_regions    is null or pr.region = any(p_regions))
      and (p_prompt_ids is null or pr.prompt_id = any(p_prompt_ids))
      and (p_topic_ids  is null or pr.prompt_id in (
            select pp.id from public.prompts pp where pp.topic_id = any(p_topic_ids)))
  ),
  adomains as materialized (
    select distinct c.prompt_result_id as rid, cu.domain as d
    from prompt_result_citations c
    join citation_urls cu on cu.id = c.url_id
    where c.brand_id = p_brand_id
      and c.prompt_result_id in (select rid from answers)
  ),
  dtags as materialized (
    select s.d,
      exists (select 1 from unnest(p_brand_domains) e
              where s.d = e or right(s.d, length(e) + 1) = '.' || e) as is_you,
      exists (select 1 from unnest(p_competitor_domains) e
              where s.d = e or right(s.d, length(e) + 1) = '.' || e) as is_comp
    from (select distinct ad.d from adomains ad) s
  ),
  per_answer as (
    select ad.rid, 1.0 / count(*) as w, bool_or(t.is_you) as you_cited
    from adomains ad join dtags t on t.d = ad.d
    group by ad.rid
  ),
  flags as materialized (
    select a.rid,
           a.we_mention or coalesce(pa.you_cited, false) as we_present,
           a.comp_present,
           coalesce(pa.w, 0) as w
    from answers a
    left join per_answer pa on pa.rid = a.rid
  ),
  domain_rows as (
    select ad.d,
      count(*) filter (where f.comp_present and not f.we_present) as competitor_answers,
      bool_or(f.we_present) as appears,
      count(*) filter (where f.we_present) as present,
      coalesce(sum(f.w) filter (where f.comp_present and not f.we_present), 0) as strength
    from adomains ad
    join dtags t on t.d = ad.d and not t.is_you and not t.is_comp
    join flags f on f.rid = ad.rid
    group by ad.d
  ),
  qualifying as (
    select f.rid from flags f where f.comp_present and not f.we_present
  ),
  mention_names as (
    select q.rid,
      case when co.id is not null
           then coalesce(nullif(trim(co.name), ''), 'Competitor')
           else coalesce(nullif(trim(x.e ->> 'name'), ''), 'Competitor')
      end as cname
    from qualifying q
    join answers a on a.rid = q.rid,
    lateral jsonb_array_elements(a.competitor_mentions) x(e)
    left join competitors co
      on co.brand_id = p_brand_id and co.id::text = x.e ->> 'competitor_id'
    where coalesce((x.e ->> 'mention_count')::numeric, 0) > 0
  ),
  domain_names as (
    select ad.d, array_agg(distinct mn.cname order by mn.cname) as names
    from adomains ad
    join dtags t on t.d = ad.d and not t.is_you and not t.is_comp
    join mention_names mn on mn.rid = ad.rid
    group by ad.d
  ),
  totals as (
    select count(*)::bigint as total_answers,
           (count(*) filter (where f.we_present))::bigint as our_answer_count
    from flags f
  )
  select dr.d, dr.competitor_answers::bigint, dr.appears, dr.strength::float8,
         coalesce(dn.names, '{}'::text[]), t.our_answer_count, t.total_answers,
         dr.present::bigint
  from domain_rows dr
  left join domain_names dn on dn.d = dr.d
  cross join totals t
  where dr.competitor_answers > 0 or dr.appears
  union all
  select null, 0, false, 0, '{}'::text[], t.our_answer_count, t.total_answers, null::bigint
  from totals t;
end;
$$;

revoke all on function public.citation_gap_domains(uuid, text[], text[], timestamptz, timestamptz, text[], text[], uuid[], uuid[]) from public, anon;
grant execute on function public.citation_gap_domains(uuid, text[], text[], timestamptz, timestamptz, text[], text[], uuid[], uuid[]) to authenticated, service_role;

comment on function public.citation_gap_domains(uuid, text[], text[], timestamptz, timestamptz, text[], text[], uuid[], uuid[]) is
  'Competitor Gaps'' sites from the raw rows, for a single prompt (00767 adds present_answers: the answers citing the site that have the brand). The row without a domain carries the totals.';

drop function if exists public.citation_competitor_sources(uuid, text[], text[], timestamptz, timestamptz, text[], text[], uuid[], uuid[]);

create or replace function public.citation_competitor_sources(
  p_brand_id uuid,
  p_brand_domains text[],
  p_competitor_domains text[],
  p_date_from timestamptz default null,
  p_date_to timestamptz default null,
  p_models text[] default null,
  p_regions text[] default null,
  p_prompt_ids uuid[] default null,
  p_topic_ids uuid[] default null
)
returns table (
  competitor_id text,
  domain text,
  answers_feeding bigint,
  strength double precision,
  gap_answers bigint
)
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '96MB'
set plan_cache_mode to 'force_custom_plan'
as $$
#variable_conflict use_column
begin
  -- An end bound at or after now() excludes nothing, but it makes the
  -- planner estimate ~1 row for recent windows (see the header).
  if p_date_to >= now() then
    p_date_to := null;
  end if;

  return query
  with allowed as (
    select 1 where auth.role() = 'service_role' or public.can_access_brand(p_brand_id)
  ),
  answers as materialized (
    select pr.id as rid, pr.competitor_mentions,
           coalesce(pr.mention_count, 0) > 0 as we_mention
    from prompt_results pr
    where exists (select 1 from allowed)
      and pr.brand_id = p_brand_id
      and pr.platform <> 'chatgpt-shopping'
      and (p_date_from  is null or pr.created_at >= p_date_from)
      and (p_date_to    is null or pr.created_at <= p_date_to)
      and (p_models     is null or pr.model_used = any(p_models))
      and (p_regions    is null or pr.region = any(p_regions))
      and (p_prompt_ids is null or pr.prompt_id = any(p_prompt_ids))
      and (p_topic_ids  is null or pr.prompt_id in (
            select pp.id from public.prompts pp where pp.topic_id = any(p_topic_ids)))
  ),
  adomains as materialized (
    select distinct c.prompt_result_id as rid, cu.domain as d
    from prompt_result_citations c
    join citation_urls cu on cu.id = c.url_id
    where c.brand_id = p_brand_id
      and c.prompt_result_id in (select rid from answers)
  ),
  dtags as materialized (
    select s.d,
      exists (select 1 from unnest(p_brand_domains) e
              where s.d = e or right(s.d, length(e) + 1) = '.' || e) as is_you,
      exists (select 1 from unnest(p_competitor_domains) e
              where s.d = e or right(s.d, length(e) + 1) = '.' || e) as is_comp
    from (select distinct ad.d from adomains ad) s
  ),
  per_answer as (
    select ad.rid, 1.0 / count(*) as w, bool_or(t.is_you) as you_cited
    from adomains ad join dtags t on t.d = ad.d
    group by ad.rid
  ),
  mentions as materialized (
    select a.rid, a.we_mention, x.e ->> 'competitor_id' as competitor_id
    from answers a,
    lateral jsonb_array_elements(a.competitor_mentions) x(e)
    where coalesce(
            jsonb_path_exists(a.competitor_mentions, '$[*] ? (@.mention_count > 0)'),
            false
          )
      and coalesce((x.e ->> 'mention_count')::numeric, 0) > 0
  )
  select m.competitor_id, ad.d,
         count(distinct m.rid)::bigint as answers_feeding,
         sum(pa.w)::float8 as strength,
         (count(distinct m.rid) filter (where not (m.we_mention or pa.you_cited)))::bigint
  from mentions m
  join adomains ad on ad.rid = m.rid
  join dtags t on t.d = ad.d and not t.is_you and not t.is_comp
  join per_answer pa on pa.rid = m.rid
  group by m.competitor_id, ad.d;
end;
$$;

revoke all on function public.citation_competitor_sources(uuid, text[], text[], timestamptz, timestamptz, text[], text[], uuid[], uuid[]) from public, anon;
grant execute on function public.citation_competitor_sources(uuid, text[], text[], timestamptz, timestamptz, text[], text[], uuid[], uuid[]) to authenticated, service_role;

comment on function public.citation_competitor_sources(uuid, text[], text[], timestamptz, timestamptz, text[], text[], uuid[], uuid[]) is
  'Each competitor''s cited sites from the raw rows, for a single prompt (00767 adds gap_answers: its answers citing the site that don''t have the brand).';

notify pgrst, 'reload schema';
