-- ============================================================================
-- 00780: a page's addresses count as one page when its citations are compared
-- ============================================================================
-- AI platforms put their own tags on a link: a text fragment
-- (#:~:text=...) or utm_source=chatgpt.com. When a platform stopped adding
-- one, Citations > Decay and the Action Center's "stopped being cited" took
-- the tagged address for a page nobody cites any more, though the page itself
-- was still cited. The reads behind both now count a page under its key, the
-- address without scheme, www, utm tags, text fragment or closing slash (the
-- rule 00778 uses for Competitor Gaps), and show it without the tags.
--
-- citation_url_decay (00667), citation_url_decay_detail (00668) and
-- ae_owned_citations (00092) keep their arguments and their result's shape.
--
-- Functions only: no table, column or index, and nothing is filled, so it
-- applies in seconds. Safe to run twice.

set lock_timeout = '5s';

-- A cited address without the tags platforms add. plpgsql with plain string
-- steps: it runs once for every address a brand's answers cite, and the
-- expressions only for the few that need them.
create or replace function public.citation_page_url(p_url text)
returns text
language plpgsql
immutable
parallel safe
as $$
declare
  v text := split_part(p_url, '#:~:', 1);
begin
  if strpos(v, 'utm_') > 0 then
    v := regexp_replace(
           regexp_replace(v, '(?<=[?&])utm_[a-z_]+=[^&#]*(&|(?=#|$))', '', 'g'),
           '[?&]+(?=#|$)', '');
  end if;
  return v;
end;
$$;

comment on function public.citation_page_url(text) is
  'A cited address without the tags AI platforms add to it: utm parameters and a text fragment (#:~:text=).';

-- The page an address names, for comparing addresses only.
create or replace function public.citation_page_key(p_url text)
returns text
language plpgsql
immutable
parallel safe
as $$
declare
  v text := public.citation_page_url(p_url);
begin
  if strpos(v, '://') > 0 then
    v := substr(v, strpos(v, '://') + 3);
  end if;
  if lower(left(v, 4)) = 'www.' then
    v := substr(v, 5);
  end if;
  if strpos(v, '?') > 0 or strpos(v, '#') > 0 then
    return regexp_replace(v, '/(?=[?#])', '');
  end if;
  return case when right(v, 1) = '/' then left(v, -1) else v end;
end;
$$;

comment on function public.citation_page_key(text) is
  'The page a cited address names: citation_page_url without scheme, www or closing slash. Two addresses with the same key are one page.';

create or replace function public.citation_url_decay(
  p_brand_id      uuid,
  p_day_from      date,
  p_day_to        date,
  p_models        text[] default null,
  p_regions       text[] default null,
  p_topic_ids     uuid[] default null,
  p_min_citations integer default 5,
  p_limit         integer default 1000
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
set work_mem to '64MB'
set plan_cache_mode to 'force_custom_plan'
as $$
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  return jsonb_build_object(
    'days', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'answers', d.answers) order by d.day)
      from (
        select r.day, sum(r.answers)::integer as answers
        from public.citation_result_daily r
        where r.brand_id = p_brand_id
          and r.day between p_day_from and p_day_to
          and (p_models    is null or r.model_used = any (p_models))
          and (p_regions   is null or r.region = any (p_regions))
          and (p_topic_ids is null or r.topic_id = any (p_topic_ids))
        group by r.day
      ) d
    ), '[]'::jsonb),
    'urls', coalesce((
      with per_url as materialized (
        select u.url_id, sum(u.citations)::integer as citations
        from public.citation_url_daily u
        where u.brand_id = p_brand_id
          and u.day between p_day_from and p_day_to
          and (p_models    is null or u.model_used = any (p_models))
          and (p_regions   is null or u.region = any (p_regions))
          and (p_topic_ids is null or u.topic_id = any (p_topic_ids))
        group by u.url_id
      ),
      -- Every address with the page it names.
      addresses as materialized (
        select cu.id, cu.url, cu.domain, cu.title, t.citations,
               public.citation_page_key(cu.url) collate "C" as page_key
        from per_url t
        join public.citation_urls cu on cu.id = t.url_id
      ),
      top_pages as materialized (
        select a.page_key, sum(a.citations)::integer as total
        from addresses a
        group by a.page_key
        having sum(a.citations) >= greatest(p_min_citations, 1)
        order by sum(a.citations) desc, a.page_key
        limit greatest(least(p_limit, 5000), 1)
      ),
      page_urls as materialized (
        select a.*, tp.total
        from top_pages tp
        join addresses a on a.page_key = tp.page_key
      ),
      -- The days of the listed pages only.
      per_day as (
        select pu.page_key, u.day, sum(u.citations)::integer as citations
        from public.citation_url_daily u
        join page_urls pu on pu.id = u.url_id
        where u.brand_id = p_brand_id
          and u.day between p_day_from and p_day_to
          and (p_models    is null or u.model_used = any (p_models))
          and (p_regions   is null or u.region = any (p_regions))
          and (p_topic_ids is null or u.topic_id = any (p_topic_ids))
        group by pu.page_key, u.day
      ),
      per_page as (
        select p.page_key,
               array_agg(p.day order by p.day) as days,
               array_agg(p.citations order by p.day) as counts
        from per_day p
        group by p.page_key
      ),
      -- The page as it is shown: its most cited address, without a tag.
      shown as (
        select distinct on (a.page_key)
               a.page_key, a.total, public.citation_page_url(a.url) as url, a.domain, a.title
        from page_urls a
        order by a.page_key, a.url ~ '#:~:|[?&]utm_', a.citations desc, a.id
      )
      select jsonb_agg(jsonb_build_object(
               'url', s.url,
               'domain', s.domain,
               'title', s.title,
               'days', to_jsonb(pp.days),
               'counts', to_jsonb(pp.counts))
             order by s.total desc, s.page_key)
      from per_page pp
      join shown s on s.page_key = pp.page_key
    ), '[]'::jsonb)
  );
end;
$$;

comment on function public.citation_url_decay(uuid, date, date, text[], text[], uuid[], integer, integer) is
  'Citation decay (#3648): the answers per day over [p_day_from, p_day_to] and, for every page cited at least p_min_citations times (the top p_limit), its cited days and daily citations, from the daily rollups (00118), as one jsonb value. A page is every address with one citation_page_key (00780). The decline rule runs in the app. Security definer, for a person who can access the brand (can_access_brand) and the service role; anyone else reads null.';

create or replace function public.citation_url_decay_detail(
  p_brand_id    uuid,
  p_url         text,
  p_day_from    date,
  p_day_to      date,
  p_models      text[] default null,
  p_regions     text[] default null,
  p_prompt_ids  uuid[] default null,
  p_recent_days integer default 7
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
  v_key    text := public.citation_page_key(p_url);
  v_url_ids bigint[];
  v_from   timestamptz := p_day_from::timestamp at time zone 'utc';
  v_to     timestamptz := (p_day_to + 1)::timestamp at time zone 'utc';
  v_recent timestamptz := (p_day_to + 1 - greatest(p_recent_days, 1))::timestamp at time zone 'utc';
begin
  if auth.role() is distinct from 'service_role'
     and not public.can_access_brand(p_brand_id) then
    return null;
  end if;

  -- The page's addresses, among the ones the brand's answers cited in the
  -- period (never the site's, which are every brand's).
  select array_agg(cu.id) into v_url_ids
  from (
    select distinct u.url_id
    from public.citation_url_daily u
    where u.brand_id = p_brand_id
      and u.day between p_day_from and p_day_to
  ) d
  join public.citation_urls cu on cu.id = d.url_id
  where public.citation_page_key(cu.url) = v_key;
  if v_url_ids is null then
    return jsonb_build_object('pairs', '[]'::jsonb, 'replacements', '[]'::jsonb);
  end if;

  return (
    with cited as (
      -- An answer counts once, however many of the page's addresses it gives.
      select distinct pr.id, pr.prompt_id, pr.model_used, pr.created_at
      from public.prompt_result_citations c
      join public.prompt_results pr on pr.id = c.prompt_result_id
      where c.url_id = any (v_url_ids)
        and c.brand_id = p_brand_id
        and c.created_at >= v_from and c.created_at < v_to
        and pr.brand_id = p_brand_id
        and pr.prompt_id is not null
        and pr.platform <> 'chatgpt-shopping'
        and (p_models     is null or pr.model_used = any (p_models))
        and (p_regions    is null or pr.region = any (p_regions))
        and (p_prompt_ids is null or pr.prompt_id = any (p_prompt_ids))
    ),
    pairs as materialized (
      select c.prompt_id, c.model_used,
             count(*)::integer as citations,
             (count(*) filter (where c.created_at >= v_recent))::integer as recent,
             max(c.created_at) as last_at
      from cited c
      group by c.prompt_id, c.model_used
    ),
    -- The answers to each pair's prompt and model after the page's last
    -- citation there, for the pairs it is no longer cited on.
    since as materialized (
      select pr.id, p.prompt_id, p.model_used
      from pairs p
      join public.prompt_results pr
        on pr.brand_id = p_brand_id
       and pr.prompt_id = p.prompt_id
       and pr.model_used is not distinct from p.model_used
       and pr.created_at > p.last_at
       and pr.created_at < v_to
      where p.recent = 0
        and pr.platform <> 'chatgpt-shopping'
        and (p_regions is null or pr.region = any (p_regions))
    ),
    instead_urls as materialized (
      select s.prompt_id, s.model_used, c.url_id, count(distinct s.id)::integer as citations
      from since s
      join public.prompt_result_citations c on c.prompt_result_id = s.id
      where c.url_id <> all (v_url_ids)
      group by s.prompt_id, s.model_used, c.url_id
    ),
    instead_pages as (
      select i.prompt_id, i.model_used, k.page_key,
             sum(i.citations)::integer as citations,
             (array_agg(cu.id order by cu.url ~ '#:~:|[?&]utm_', i.citations desc, cu.id))[1] as url_id
      from instead_urls i
      join public.citation_urls cu on cu.id = i.url_id
      cross join lateral (select public.citation_page_key(cu.url) collate "C" as page_key) k
      group by i.prompt_id, i.model_used, k.page_key
    ),
    instead as (
      select ip.*,
             row_number() over (partition by ip.prompt_id, ip.model_used
                                order by ip.citations desc, ip.url_id) as rn
      from instead_pages ip
    )
    select jsonb_build_object(
      'pairs', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'prompt_id', p.prompt_id,
                 'prompt_text', pp.text,
                 'model', p.model_used,
                 'citations', p.citations,
                 'recent', p.recent,
                 'last_cited', (p.last_at at time zone 'utc')::date)
               order by p.recent > 0, p.citations desc, p.prompt_id)
        from pairs p
        left join public.prompts pp on pp.id = p.prompt_id
      ), '[]'::jsonb),
      'replacements', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'prompt_id', a.prompt_id,
                 'model', a.model_used,
                 'answers', a.answers,
                 'urls', coalesce((
                   select jsonb_agg(jsonb_build_object(
                            'url', public.citation_page_url(cu.url), 'domain', cu.domain, 'title', cu.title,
                            'citations', i.citations)
                          order by i.rn)
                   from instead i
                   join public.citation_urls cu on cu.id = i.url_id
                   where i.prompt_id = a.prompt_id
                     and i.model_used is not distinct from a.model_used
                     and i.rn <= 3
                 ), '[]'::jsonb)))
        from (
          select s.prompt_id, s.model_used, count(*)::integer as answers
          from since s
          group by s.prompt_id, s.model_used
        ) a
      ), '[]'::jsonb)
    )
  );
end;
$$;

comment on function public.citation_url_decay_detail(uuid, text, date, date, text[], text[], uuid[], integer) is
  'Citation decay (#3648): for one cited page over [p_day_from, p_day_to], under every address with its citation_page_key (00780), its citations per prompt and model (total, in the last p_recent_days, last cited day) and, where it is no longer cited, the answers since and the 3 pages they cite most, as one jsonb value. Security definer, for a person who can access the brand (can_access_brand) and the service role; anyone else reads null.';

create or replace function public.ae_owned_citations(
  p_brand_id uuid, p_cur_from timestamptz, p_prev_from timestamptz
) returns jsonb
language sql stable
as $$
  with owned as (
    select regexp_replace(lower(domain), '^www\.', '') as d
    from public.brand_domains where brand_id = p_brand_id
  ),
  per_url as materialized (
    select url_id,
      count(*) filter (where created_at >= p_cur_from) as cur_citations,
      count(*) filter (where created_at < p_cur_from) as prev_citations
    from public.prompt_result_citations
    where brand_id = p_brand_id and created_at >= p_prev_from
    group by url_id
  ),
  own_urls as (
    select u.id, u.url, public.citation_page_key(u.url) collate "C" as page_key,
           p.cur_citations, p.prev_citations
    from per_url p
    join public.citation_urls u on u.id = p.url_id
    where exists (
      select 1 from owned o
      where regexp_replace(lower(u.domain), '^www\.', '') = o.d
         or regexp_replace(lower(u.domain), '^www\.', '') like '%.' || o.d
    )
  )
  select coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) from (
    select public.citation_page_url((array_agg(
             o.url order by o.url ~ '#:~:|[?&]utm_', o.cur_citations + o.prev_citations desc, o.id
           ))[1]) as url,
           sum(o.cur_citations)::bigint as cur_citations,
           sum(o.prev_citations)::bigint as prev_citations
    from own_urls o
    group by o.page_key
    order by sum(o.cur_citations + o.prev_citations) desc, o.page_key
    limit 300
  ) x
$$;

revoke execute on function public.citation_page_url(text) from public, anon;
revoke execute on function public.citation_page_key(text) from public, anon;
grant execute on function public.citation_page_url(text) to authenticated, service_role;
grant execute on function public.citation_page_key(text) to authenticated, service_role;

revoke execute on function public.citation_url_decay(uuid, date, date, text[], text[], uuid[], integer, integer)
  from public, anon;
grant execute on function public.citation_url_decay(uuid, date, date, text[], text[], uuid[], integer, integer)
  to authenticated, service_role;

revoke execute on function public.citation_url_decay_detail(uuid, text, date, date, text[], text[], uuid[], integer)
  from public, anon;
grant execute on function public.citation_url_decay_detail(uuid, text, date, date, text[], text[], uuid[], integer)
  to authenticated, service_role;

revoke all on function public.ae_owned_citations(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.ae_owned_citations(uuid, timestamptz, timestamptz) to service_role;

reset lock_timeout;

notify pgrst, 'reload schema';
