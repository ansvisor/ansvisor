-- ============================================================================
-- 00812: own_cited_pages also says what hangs on the first page (#4265)
-- ============================================================================
-- own_cited_pages (00808) with three more figures, the rest as it was:
--
--   * topThree: the answers citing one of the three most cited pages, for
--     the line on Citations > Summary > Your pages;
--   * topPrompts: the prompts citing the first page, the 50 with the most
--     such answers, for the Action Center's finding;
--   * shared, on each page: how many of the first page's prompts cite it too,
--     to pick the page to strengthen for them.
--
-- Function only: no table, column or index, and nothing is filled, so it
-- applies in seconds. Safe to run twice.

set lock_timeout = '5s';

create or replace function public.own_cited_pages(
  p_brand_id   uuid,
  p_from       timestamptz default null,
  p_until      timestamptz default null,
  p_models     text[] default null,
  p_regions    text[] default null,
  p_topic_ids  uuid[] default null,
  p_prompt_ids uuid[] default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
set jit to 'off'
set enable_nestloop to off
as $$
declare
  v_from    timestamptz := coalesce(p_from, '-infinity'::timestamptz);
  -- Exclusive.
  v_until   timestamptz := coalesce(p_until, 'infinity'::timestamptz);
  v_own     text[];
  v_like    text[];
  v_domains text[];
  v_url_ids bigint[];
  v_result  jsonb;
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  select array_agg(distinct o.domain) into v_own
  from (
    select lower(regexp_replace(regexp_replace(trim(bd.domain),
             '^[a-z][a-z0-9+.-]*://', '', 'i'), '^www\.|[/:].*$', '', 'g')) as domain
    from public.brand_domains bd
    where bd.brand_id = p_brand_id
  ) o
  where o.domain <> '';
  if v_own is null then
    v_own := '{}';
  end if;
  select array_agg('%.' || replace(o, '_', '\_')) into v_like from unnest(v_own) o;

  -- With the subdomains its answers cited, from the daily rollup: the
  -- addresses below are then found by domain, through an index.
  select v_own || array_agg(distinct d.domain) into v_domains
  from public.citation_domain_daily d
  where d.brand_id = p_brand_id
    and d.day >= (v_from at time zone 'utc')::date
    and d.day <= (v_until at time zone 'utc')::date
    and d.domain like any (v_like);
  v_domains := coalesce(v_domains, v_own);

  -- Taken by id below: with their list in hand, their citations are found
  -- through an index with nested loops off, as they are here. The newest
  -- days are often past the tables' statistics, and a plan expecting one
  -- answer in them read the window again for every citation (00705).
  select array_agg(cu.id) into v_url_ids
  from public.citation_urls cu
  where cu.domain = any (v_domains);

  with answers as materialized (
    select pr.id, pr.prompt_id
    from public.prompt_results pr
    where pr.brand_id = p_brand_id
      and pr.created_at >= v_from
      and pr.created_at < v_until
      and pr.prompt_id is not null
      and pr.platform is distinct from 'chatgpt-shopping'
      and (p_models     is null or pr.model_used = any (p_models))
      and (p_regions    is null or pr.region = any (p_regions))
      and (p_prompt_ids is null or pr.prompt_id = any (p_prompt_ids))
      and (p_topic_ids  is null or pr.prompt_id in (
        select p.id from public.prompts p where p.topic_id = any (p_topic_ids)))
  ),
  cited as materialized (
    select c.url_id, a.id, a.prompt_id
    from public.prompt_result_citations c
    join answers a on a.id = c.prompt_result_id
    where c.brand_id = p_brand_id
      and c.url_id = any (v_url_ids)
      and c.created_at >= v_from
      and c.created_at < v_until
  ),
  -- Each cited address with the page it names.
  addresses as materialized (
    select n.url_id, n.citations, clean.url,
           public.citation_page_key(clean.url) collate "C" as page_key,
           clean.url is distinct from ou.url as tagged
    from (select ci.url_id, count(*) as citations from cited ci group by ci.url_id) n
    join public.citation_urls ou on ou.id = n.url_id
    cross join lateral (select split_part(ou.url, '#', 1) as url) f
    cross join lateral (
      select case when strpos(f.url, '?') > 0 then
               regexp_replace(
                 regexp_replace(f.url,
                   '(?<=[?&])(gclid|gbraid|wbraid|gad_source|gad_campaignid|srsltid|fbclid|msclkid|dclid|yclid|mc_cid|mc_eid|igshid|_hsenc|_hsmi)=[^&]*(&|$)',
                   '', 'gi'),
                 '[?&]+$', '')
             else f.url end as url
    ) clean
    where ou.id = any (v_url_ids)
  ),
  -- An answer counts once for a page, however many of its addresses it gives.
  hits as materialized (
    select distinct ci.id, ci.prompt_id, a.page_key
    from cited ci
    join addresses a on a.url_id = ci.url_id
  ),
  pages as materialized (
    select h.page_key, count(*)::integer as answers,
           count(distinct h.prompt_id)::integer as prompts
    from hits h
    group by h.page_key
  ),
  prompt_answers as (
    select h.prompt_id, count(distinct h.id)::integer as answers
    from hits h
    group by h.prompt_id
    having count(distinct h.id) >= 10
  ),
  -- The pages with a real share of a prompt's answers; a host alone is a home page.
  strong as materialized (
    select h.prompt_id, h.page_key, pa.answers, count(*)::integer as cited
    from hits h
    join prompt_answers pa on pa.prompt_id = h.prompt_id
    where strpos(h.page_key, '/') > 0 or strpos(h.page_key, '?') > 0
    group by h.prompt_id, h.page_key, pa.answers
    having count(*) * 10 >= pa.answers * 3
  ),
  strong_hits as materialized (
    select h.id, h.prompt_id, h.page_key
    from hits h
    join strong s on s.prompt_id = h.prompt_id and s.page_key = h.page_key
  ),
  together as (
    select x.prompt_id, x.page_key as key_a, y.page_key as key_b, count(*)::integer as answers
    from strong_hits x
    join strong_hits y on y.id = x.id and y.page_key > x.page_key
    group by x.prompt_id, x.page_key, y.page_key
  ),
  turns as materialized (
    select a.prompt_id, a.page_key as key_a, b.page_key as key_b, a.answers,
           a.cited as cited_a, b.cited as cited_b, coalesce(t.answers, 0) as both_cited
    from strong a
    join strong b on b.prompt_id = a.prompt_id and b.page_key > a.page_key
    left join together t
      on t.prompt_id = a.prompt_id and t.key_a = a.page_key and t.key_b = b.page_key
    where least(a.cited, b.cited) > 2 * coalesce(t.answers, 0)
  ),
  pairs as materialized (
    select t.key_a, t.key_b,
           sum(t.answers)::integer as answers,
           sum(t.cited_a)::integer as cited_a,
           sum(t.cited_b)::integer as cited_b,
           sum(t.both_cited)::integer as both_cited,
           count(*)::integer as prompts
    from turns t
    group by t.key_a, t.key_b
  ),
  top_pairs as materialized (
    select p.* from pairs p
    order by p.prompts desc, p.answers desc, p.key_a, p.key_b
    limit 50
  ),
  top_pages as materialized (
    select p.* from pages p
    order by p.answers desc, p.page_key
    limit 4
  ),
  first_page as materialized (
    select tp.page_key from top_pages tp order by tp.answers desc, tp.page_key limit 1
  ),
  -- The prompts that cite the first page, and in how many answers.
  first_prompts as materialized (
    select h.prompt_id, count(*)::integer as answers
    from hits h
    join first_page fp on fp.page_key = h.page_key
    group by h.prompt_id
  ),
  -- How many of those prompts cite each of the other pages too.
  shared as (
    select h.page_key, count(distinct h.prompt_id)::integer as prompts
    from hits h
    join first_prompts fp on fp.prompt_id = h.prompt_id
    where h.page_key in (select tp.page_key from top_pages tp)
    group by h.page_key
  ),
  -- A page as it is shown: its most cited address, without a tag.
  shown as materialized (
    select distinct on (a.page_key) a.page_key, public.citation_page_url(a.url) as url
    from addresses a
    where a.page_key in (
      select tp.page_key from top_pages tp
      union all select key_a from top_pairs
      union all select key_b from top_pairs)
    order by a.page_key, a.tagged or a.url ~ '[?&]utm_', a.citations desc, a.url_id
  )
  select jsonb_build_object(
    'answers', (select count(distinct h.id) from hits h),
    'pageCount', (select count(*) from pages),
    'topThree', (
      select count(distinct h.id) from hits h
      where h.page_key in (
        select tp.page_key from top_pages tp order by tp.answers desc, tp.page_key limit 3)
    ),
    'topPrompts', coalesce((
      select jsonb_agg(jsonb_build_object('id', q.prompt_id, 'text', q.text, 'answers', q.answers)
             order by q.answers desc, q.prompt_id)
      from (
        select fp.prompt_id, pp.text, fp.answers
        from first_prompts fp
        join public.prompts pp on pp.id = fp.prompt_id
        order by fp.answers desc, fp.prompt_id
        limit 50
      ) q
    ), '[]'::jsonb),
    'pages', coalesce((
      select jsonb_agg(jsonb_build_object(
               'url', s.url, 'answers', tp.answers, 'prompts', tp.prompts,
               'shared', coalesce(sh.prompts, 0))
             order by tp.answers desc, tp.page_key)
      from top_pages tp
      join shown s on s.page_key = tp.page_key
      left join shared sh on sh.page_key = tp.page_key
    ), '[]'::jsonb),
    'pairCount', (select count(*) from pairs),
    'promptCount', (select count(distinct t.prompt_id) from turns t),
    'pairs', coalesce((
      select jsonb_agg(jsonb_build_object(
               'urlA', sa.url, 'urlB', sb.url,
               'answers', tp.answers, 'citedA', tp.cited_a, 'citedB', tp.cited_b,
               'together', tp.both_cited, 'promptCount', tp.prompts,
               'prompts', (
                 select jsonb_agg(jsonb_build_object(
                          'id', q.prompt_id,
                          'text', (select pp.text from public.prompts pp where pp.id = q.prompt_id),
                          'answers', q.answers,
                          'citedA', q.cited_a, 'citedB', q.cited_b)
                        order by q.answers desc, q.prompt_id)
                 from (
                   select t.* from turns t
                   where t.key_a = tp.key_a and t.key_b = tp.key_b
                   order by t.answers desc, t.prompt_id
                   limit 50
                 ) q
               ))
             order by tp.prompts desc, tp.answers desc, tp.key_a, tp.key_b)
      from top_pairs tp
      join shown sa on sa.page_key = tp.key_a
      join shown sb on sb.page_key = tp.key_b
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

comment on function public.own_cited_pages(uuid, timestamptz, timestamptz, text[], text[], uuid[], uuid[]) is
  'Citations › Summary › Your pages (#4264, #4265): over the answers in [p_from, p_until) citing the brand''s own site, the four pages cited in most of them, how many cite one of the first three, the first page''s prompts, and the pairs of pages that take turns on a prompt, as one jsonb value. A page is every address with one citation_page_key (00780), fragments and click tags aside. Security definer, for a person who can access the brand (can_access_brand) and the service role; anyone else reads null.';

revoke all on function public.own_cited_pages(uuid, timestamptz, timestamptz, text[], text[], uuid[], uuid[])
  from public, anon;
grant execute on function public.own_cited_pages(uuid, timestamptz, timestamptz, text[], text[], uuid[], uuid[])
  to authenticated, service_role;

reset lock_timeout;

notify pgrst, 'reload schema';
