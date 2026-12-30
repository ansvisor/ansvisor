-- ============================================================================
-- 00781: a decaying page's details open quickly on a large brand
-- ============================================================================
-- Since 00780 a page is every address with its key, and the details looked
-- those up among all the addresses the brand's answers cited in the period.
-- On a brand with tens of thousands of them the first open could run into the
-- statement timeout. The list (citation_url_decay) already knows each page's
-- addresses: it now returns their ids (url_ids), and the details
-- (citation_url_decay_detail) take them (p_url_ids). Without them the lookup
-- stays. The pages cited instead are read from each prompt's 30 most cited
-- addresses, not from all of them.
--
-- The ids only choose addresses: every row read is still the one brand's.
--
-- Functions only, so it applies in seconds. Safe to run twice.

set lock_timeout = '5s';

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
      -- Its addresses, for the page's details (citation_url_decay_detail): the
      -- most cited ones, as platforms can add hundreds of tags to a page.
      page_ids as (
        select r.page_key, jsonb_agg(r.id order by r.place) as ids
        from (
          select pu.page_key, pu.id,
                 row_number() over (partition by pu.page_key
                                    order by pu.citations desc, pu.id) as place
          from page_urls pu
        ) r
        where r.place <= 500
        group by r.page_key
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
               'url_ids', pi.ids,
               'days', to_jsonb(pp.days),
               'counts', to_jsonb(pp.counts))
             order by s.total desc, s.page_key)
      from per_page pp
      join shown s on s.page_key = pp.page_key
      join page_ids pi on pi.page_key = pp.page_key
    ), '[]'::jsonb)
  );
end;
$$;

-- Dropped first: the new argument would make a second function of it, and a
-- call without the argument would then match both.
drop function if exists public.citation_url_decay_detail(uuid, text, date, date, text[], text[], uuid[], integer);

create or replace function public.citation_url_decay_detail(
  p_brand_id    uuid,
  p_url         text,
  p_day_from    date,
  p_day_to      date,
  p_models      text[] default null,
  p_regions     text[] default null,
  p_prompt_ids  uuid[] default null,
  p_recent_days integer default 7,
  p_url_ids     bigint[] default null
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

  -- The page's addresses: the ones the list named (citation_url_decay), or,
  -- without them, looked up among all the addresses the brand's answers cited
  -- in the period, which takes seconds on a large brand. Either way only the
  -- brand's own rows are read below.
  v_url_ids := nullif(p_url_ids[1:500], '{}');
  if v_url_ids is null then
    select array_agg(cu.id) into v_url_ids
    from (
      select distinct u.url_id
      from public.citation_url_daily u
      where u.brand_id = p_brand_id
        and u.day between p_day_from and p_day_to
    ) d
    join public.citation_urls cu on cu.id = d.url_id
    where public.citation_page_key(cu.url) = v_key;
  end if;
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
    -- The most cited addresses of each pair, before their pages are read.
    instead_urls as materialized (
      select w.*
      from (
        select s.prompt_id, s.model_used, c.url_id, count(distinct s.id)::integer as citations,
               row_number() over (partition by s.prompt_id, s.model_used
                                  order by count(distinct s.id) desc, c.url_id) as place
        from since s
        join public.prompt_result_citations c on c.prompt_result_id = s.id
        where c.url_id <> all (v_url_ids)
        group by s.prompt_id, s.model_used, c.url_id
      ) w
      where w.place <= 30
    ),
    instead_pages as (
      select i.prompt_id, i.model_used, k.page_key,
             sum(i.citations)::integer as citations,
             (array_agg(cu.id order by cu.url ~ '#:~:|[?&]utm_', i.citations desc, cu.id))[1] as url_id
      from instead_urls i
      join public.citation_urls cu on cu.id = i.url_id
      cross join lateral (select public.citation_page_key(cu.url) collate "C" as page_key) k
      where k.page_key <> v_key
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

comment on function public.citation_url_decay_detail(uuid, text, date, date, text[], text[], uuid[], integer, bigint[]) is
  'Citation decay (#3648): for one cited page over [p_day_from, p_day_to], under the addresses in p_url_ids (citation_url_decay''s url_ids) or, without them, every address with its citation_page_key (00780), its citations per prompt and model (total, in the last p_recent_days, last cited day) and, where it is no longer cited, the answers since and the 3 pages they cite most, as one jsonb value. Security definer, for a person who can access the brand (can_access_brand) and the service role; anyone else reads null.';

revoke execute on function public.citation_url_decay(uuid, date, date, text[], text[], uuid[], integer, integer)
  from public, anon;
grant execute on function public.citation_url_decay(uuid, date, date, text[], text[], uuid[], integer, integer)
  to authenticated, service_role;

revoke execute on function public.citation_url_decay_detail(uuid, text, date, date, text[], text[], uuid[], integer, bigint[])
  from public, anon;
grant execute on function public.citation_url_decay_detail(uuid, text, date, date, text[], text[], uuid[], integer, bigint[])
  to authenticated, service_role;

reset lock_timeout;

notify pgrst, 'reload schema';
